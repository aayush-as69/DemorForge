import fs from "node:fs";
import { Readable } from "node:stream";
import { and, eq, desc } from "drizzle-orm";
import { db, assets } from "../../db/index.js";
import { r, ApiError } from "../lib/http.js";
import { ownedProject, ownedAsset } from "../lib/access.js";
import { config } from "../lib/config.js";
import { storeAsset } from "../services/recording_service.js";
import { ensureLocal, removeKey } from "../services/storage_service.js";
import { UPLOAD_KINDS } from "../services/media_service.js";
import { publicAsset, logActivity } from "./util.js";

/** Concurrent-upload gate: bounds how many request bodies are buffered at once. */
let activeUploads = 0;
function acquireUploadSlot() {
  if (activeUploads >= config.maxConcurrentUploads) throw new ApiError(429, "Too many uploads in progress. Try again shortly.", "busy");
  activeUploads++; let done = false;
  return () => { if (!done) { done = true; activeUploads--; } };
}

/** Parses multipart/form-data from a byte-counted copy of the request body; aborts as soon as `cap` bytes are exceeded. */
export async function parseLimitedForm(req, cap, tooLarge) {
  if (!req.body) throw new ApiError(400, "Expected multipart/form-data", "invalid_form");
  let seen = 0; const reader = req.body.getReader();
  const limited = new ReadableStream({
    async pull(ctrl) {
      const { done, value } = await reader.read();
      if (done) return ctrl.close();
      seen += value.byteLength;
      if (seen > cap) { reader.cancel().catch(() => {}); return ctrl.error(tooLarge()); }
      ctrl.enqueue(value);
    },
    cancel(reason) { return reader.cancel(reason); },
  });
  try {
    return await new Request("http://upload.local/", { method: "POST", headers: { "content-type": req.headers.get("content-type") }, body: limited, duplex: "half" }).formData();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (seen > cap) throw tooLarge();
    throw new ApiError(400, "Expected multipart/form-data", "invalid_form");
  }
}

const LIMIT = { image: 25 * 1024 * 1024, audio: 150 * 1024 * 1024 };

export const assetRoutes = [
  r("GET", "/projects/:id/assets", async (c) => {
    const p = await ownedProject(c.user, c.params.id);
    const conds = [eq(assets.projectId, p.id)];
    if (c.query.kind) conds.push(eq(assets.kind, c.query.kind));
    const rows = await db.select().from(assets).where(and(...conds)).orderBy(desc(assets.createdAt)).limit(300);
    return { assets: rows.map(publicAsset) };
  }),
  r("POST", "/projects/:id/assets", async (c) => {
    const p = await ownedProject(c.user, c.params.id);
    const cap = config.maxUploadBytes + 1_000_000; // file limit + multipart overhead
    const tooLarge = () => new ApiError(413, `Upload exceeds the ${Math.round(config.maxUploadBytes / 1048576)} MB limit`, "too_large");
    const len = Number(c.req.headers.get("content-length") || 0);
    if (len > cap) throw tooLarge(); // rejected before a single body byte is read
    if (!/^multipart\/form-data/i.test(c.req.headers.get("content-type") || "")) throw new ApiError(400, "Expected multipart/form-data", "invalid_form");
    const release = acquireUploadSlot();
    let form;
    try {
      // The Content-Length header can be absent or wrong (chunked uploads), so the real byte count is enforced while reading.
      form = await parseLimitedForm(c.req, cap, tooLarge);
    } finally { release(); }
    const file = form.get("file"); const kind = String(form.get("kind") || "");
    if (!file || typeof file === "string") throw new ApiError(422, "A file is required", "validation_error");
    const family = UPLOAD_KINDS[kind]; if (!family) throw new ApiError(422, `kind must be one of: ${Object.keys(UPLOAD_KINDS).join(", ")}`, "validation_error");
    const max = family === "video" ? config.maxUploadBytes : LIMIT[family];
    if (file.size > max) throw new ApiError(413, `${family} files may be at most ${Math.round(max / 1048576)} MB`, "too_large");
    const sceneId = form.get("sceneId") ? String(form.get("sceneId")).slice(0, 40) : null;
    let meta = {}; try { meta = form.get("meta") ? JSON.parse(String(form.get("meta"))) : {}; } catch { /* ignore */ }
    const row = await storeAsset({ user: c.user, projectId: p.id, kind, name: String(form.get("name") || file.name || kind), buf: Buffer.from(await file.arrayBuffer()), sceneId, meta: typeof meta === "object" && meta ? { source: String(meta.source || "upload").slice(0, 30) } : {} });
    await logActivity(p.id, c.user.id, "asset", `Added ${kind} “${row.name}”`);
    return { asset: publicAsset(row) };
  }, { limit: ["upload", 60, 60_000] }),
  r("PUT", "/assets/:id", async (c) => {
    const a = await ownedAsset(c.user, c.params.id); const b = await c.json();
    const patch = {};
    if ("sceneId" in b) patch.sceneId = b.sceneId ? String(b.sceneId).slice(0, 40) : null;
    if (typeof b.name === "string" && b.name.trim()) patch.name = b.name.trim().slice(0, 120);
    if (typeof b.kind === "string" && UPLOAD_KINDS[b.kind] === UPLOAD_KINDS[a.kind]) patch.kind = b.kind;
    const [u] = Object.keys(patch).length ? await db.update(assets).set(patch).where(eq(assets.id, a.id)).returning() : [a];
    return { asset: publicAsset(u) };
  }),
  r("DELETE", "/assets/:id", async (c) => { const a = await ownedAsset(c.user, c.params.id); await db.delete(assets).where(eq(assets.id, a.id)); await removeKey(a.storageKey).catch(() => {}); return { ok: true }; }),
  r("GET", "/assets/:id/file", async (c) => {
    const a = await ownedAsset(c.user, c.params.id);
    const file = await ensureLocal(a.storageKey);
    const size = fs.statSync(file).size;
    const headers = { "content-type": a.mime, "accept-ranges": "bytes", "x-content-type-options": "nosniff", "content-security-policy": "sandbox", "cache-control": "private, max-age=3600" };
    if (c.query.download) headers["content-disposition"] = `attachment; filename="${a.name.replace(/[^\w.\- ]/g, "_")}${a.name.includes(".") ? "" : "." + a.storageKey.split(".").pop()}"`;
    const range = c.req.headers.get("range")?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      let start = range[1] ? Number(range[1]) : size - Number(range[2] || 0); let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      end = Math.min(end, size - 1);
      if (!(start >= 0 && start <= end)) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
      return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: 206, headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) } });
    }
    return new Response(Readable.toWeb(fs.createReadStream(file)), { headers: { ...headers, "content-length": String(size) } });
  }),
];
