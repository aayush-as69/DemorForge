// Stores uploaded/recorded media safely and normalises it for rendering.
import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db, assets } from "../../db/index.js";
import { newKey, saveBuffer, prepareKeyPath, registerFile, keyToPath, ensureLocal } from "./storage_service.js";
import { validateUpload, extForMime, probe, transcodeToMp4, safeName, videoFrameToPng } from "./media_service.js";

/** Validates (magic bytes), stores, probes and records an asset. Browser recordings (webm) are transcoded to MP4 so duration/seek metadata is reliable. */
export async function storeAsset({ user, projectId, kind, name, buf, sceneId = null, meta = {} }) {
  let mime = validateUpload({ kind, buf, size: buf.length });
  let key = newKey(projectId, kind, extForMime(mime));
  let file = await saveBuffer(key, buf, mime);
  if (kind === "recording" && mime === "video/webm") {
    const outKey = newKey(projectId, kind, "mp4");
    const out = await prepareKeyPath(outKey);
    await transcodeToMp4(file, out);
    await fs.rm(file, { force: true });
    key = outKey; mime = "video/mp4"; file = await registerFile(outKey, mime);
  }
  let info = { duration: null, width: null, height: null, hasAudio: false };
  try { info = await probe(file); } catch { /* images/audio probe can fail for exotic files; keep nulls */ }
  const [row] = await db.insert(assets).values({
    projectId, userId: user.id, kind, name: safeName(name), storageKey: key, mime, size: (await fs.stat(file)).size,
    durationSec: kind === "recording" || kind === "audio" || kind === "music" ? info.duration : null, width: info.width, height: info.height, hasAudio: !!info.hasAudio, sceneId, meta,
  }).returning();
  return row;
}

export async function thumbnailFor(asset) {
  const file = await ensureLocal(asset.storageKey);
  const tmp = keyToPath(asset.storageKey) + ".thumb.png";
  await videoFrameToPng(file, tmp, Math.min(1, (asset.durationSec || 1) / 2));
  return tmp;
}
export const assetFileInfo = (a) => ({ id: a.id, kind: a.mime.startsWith("image") ? "image" : a.mime.startsWith("video") ? "video" : "audio", width: a.width, height: a.height, duration: a.durationSec, hasAudio: a.hasAudio });
export { path, eq };
