import fs from "node:fs";
import { eq, desc } from "drizzle-orm";
import { db, walkthroughs, assets, scripts } from "../../db/index.js";
import { r, ApiError } from "../lib/http.js";
import { v, parse } from "../lib/validate.js";
import { ownedProject, ownedWalkthrough } from "../lib/access.js";
import { assertPublicUrl } from "../lib/ssrf.js";
import { encryptSecret, decryptSecret } from "../lib/crypto.js";
import { enqueueJob, registerJobHandler } from "../lib/jobs.js";
import { workDir } from "../services/storage_service.js";
import { playwrightStatus, inspectSite, runWorkflows } from "../services/browser_agent.js";
import { proposePlan, validatePlan } from "../services/website_analyzer.js";
import { storeAsset } from "../services/recording_service.js";
import { logActivity, publicAsset } from "./util.js";

const publicWt = (w) => { const { credentialsEnc, ...rest } = w; return { ...rest, hasStoredCredentials: !!credentialsEnc }; };

async function autoAssociate(projectId, workflows) {
  const [script] = await db.select().from(scripts).where(eq(scripts.projectId, projectId)).orderBy(desc(scripts.updatedAt)).limit(1);
  if (!script) return [];
  const existing = await db.select().from(assets).where(eq(assets.projectId, projectId));
  const used = new Set(existing.filter((a) => a.sceneId && a.kind !== "audio").map((a) => a.sceneId));
  const free = script.scenes.filter((s) => !used.has(s.id));
  const links = [];
  const claim = async (assetId, roles) => {
    const idx = free.findIndex((s) => roles.includes(s.role)); if (idx < 0) return;
    const [sc] = free.splice(idx, 1);
    await db.update(assets).set({ sceneId: sc.id }).where(eq(assets.id, assetId));
    links.push({ assetId, sceneId: sc.id, sceneTitle: sc.title });
  };
  for (const w of workflows.filter((x) => x.videoAssetId)) await claim(w.videoAssetId, ["demonstration", "features"]);
  for (const w of workflows) for (const sid of (w.screenshotAssetIds || []).slice(0, 1)) await claim(sid, ["solution", "features", "demonstration", "impact", "hook"]);
  return links;
}

registerJobHandler("walkthrough", async ({ walkthroughId }, ctx) => {
  const [wt] = await db.select().from(walkthroughs).where(eq(walkthroughs.id, walkthroughId)).limit(1);
  if (!wt) throw new Error("Walkthrough not found");
  await db.update(walkthroughs).set({ status: "running", error: null, updatedAt: new Date() }).where(eq(walkthroughs.id, wt.id));
  const user = { id: ctx.job.userId };
  let creds = null; let dir = null;
  try {
    if (wt.credentialsEnc && wt.credentialsApproved) creds = JSON.parse(decryptSecret(wt.credentialsEnc));
    dir = await workDir(`wt-${wt.id}`);
    const out = await runWorkflows({ plan: wt.plan, inspection: wt.inspection, allowedHosts: wt.allowedHosts, credentials: creds, workDir: dir, onLog: ctx.log, onProgress: ctx.progress, signal: ctx.signal, onChild: ctx.onChild });
    const workflows = [];
    for (const w of out.workflows) {
      const entry = { workflowId: w.workflowId, title: w.title, status: w.status, error: w.error, steps: w.steps, sceneHint: w.sceneHint };
      if (w.videoPath && w.status !== "failed") {
        try {
          const buf = fs.readFileSync(w.videoPath);
          const a = await storeAsset({ user, projectId: wt.projectId, kind: "recording", name: `Walkthrough – ${w.title}`, buf, meta: { source: "walkthrough", walkthroughId: wt.id, workflowId: w.workflowId, status: w.status } });
          entry.videoAssetId = a.id;
        } catch (e) { entry.videoError = e.message; ctx.log(`Could not store recording for “${w.title}”: ${e.message}`); }
      }
      entry.screenshotAssetIds = [];
      for (const s of w.screenshots) {
        const a = await storeAsset({ user, projectId: wt.projectId, kind: "screenshot", name: `${w.title} – ${s.label}`.slice(0, 110), buf: s.buffer, meta: { source: "walkthrough", walkthroughId: wt.id, url: s.url, elements: s.elements.map((e) => ({ id: `${w.workflowId}-${e.id}`, text: e.text, tag: e.tag, box: e.box })) } });
        entry.screenshotAssetIds.push(a.id);
      }
      workflows.push(entry);
    }
    const links = await autoAssociate(wt.projectId, workflows);
    const okAll = workflows.every((w) => w.status === "success"), anyOk = workflows.some((w) => w.status !== "failed");
    const status = out.loginError ? "failed" : okAll ? "completed" : anyOk ? "partial" : "failed";
    await db.update(walkthroughs).set({ status, results: { workflows, sceneLinks: links, loginError: out.loginError || null, finishedAt: new Date().toISOString() }, updatedAt: new Date() }).where(eq(walkthroughs.id, wt.id));
    await logActivity(wt.projectId, ctx.job.userId, "walkthrough", `Website walkthrough ${status}: ${workflows.filter((w) => w.status === "success").length}/${workflows.length} workflows recorded`);
    if (status === "failed") throw new Error(out.loginError || "No workflow could be recorded. Use the manual recording fallback.");
    return {};
  } catch (e) {
    await db.update(walkthroughs).set({ status: e.cancelled ? "cancelled" : "failed", error: e.cancelled ? "Cancelled" : String(e.message).slice(0, 500), updatedAt: new Date() }).where(eq(walkthroughs.id, wt.id));
    throw e;
  } finally {
    // Raw browser recordings were copied into storage as assets above; the scratch directory is no longer needed.
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    // credentials are only kept as long as required
    await db.update(walkthroughs).set({ credentialsEnc: null }).where(eq(walkthroughs.id, wt.id));
  }
});

export const walkthroughRoutes = [
  r("GET", "/playwright/status", async () => ({ playwright: await playwrightStatus() })),
  r("GET", "/projects/:id/walkthroughs", async (c) => { const p = await ownedProject(c.user, c.params.id); return { walkthroughs: (await db.select().from(walkthroughs).where(eq(walkthroughs.projectId, p.id)).orderBy(desc(walkthroughs.createdAt))).map(publicWt) }; }),
  r("GET", "/walkthroughs/:id", async (c) => {
    const w = await ownedWalkthrough(c.user, c.params.id);
    const ids = [...(w.inspection?.pages || []).map((p) => p.assetId), ...(w.results?.workflows || []).flatMap((x) => [x.videoAssetId, ...(x.screenshotAssetIds || [])])].filter(Boolean);
    const rows = ids.length ? (await db.select().from(assets).where(eq(assets.projectId, w.projectId))).filter((a) => ids.includes(a.id)) : [];
    return { walkthrough: publicWt(w), assets: rows.map(publicAsset) };
  }),
  r("POST", "/projects/:id/walkthroughs", async (c) => {
    const p = await ownedProject(c.user, c.params.id);
    const b = parse({ url: v.url(), extraHosts: v.arr({ max: 4, optional: true }) }, await c.json());
    const st = await playwrightStatus();
    if (!st.available) throw new ApiError(503, `Browser automation is unavailable: ${st.hint}. You can use the manual Recordings studio instead.`, "playwright_unavailable");
    const u = await assertPublicUrl(b.url);
    const hosts = [u.hostname.toLowerCase()];
    for (const h of b.extraHosts || []) { const host = String(h).toLowerCase().replace(/^https?:\/\//, "").split("/")[0]; await assertPublicUrl(`https://${host}`); hosts.push(host); }
    const [w] = await db.insert(walkthroughs).values({ projectId: p.id, userId: c.user.id, url: b.url, allowedHosts: hosts }).returning();
    try {
      const insp = await inspectSite({ url: b.url, allowedHosts: hosts, maxPages: 6 });
      const pages = [];
      for (const [i, pg] of insp.pages.entries()) {
        const a = await storeAsset({ user: c.user, projectId: p.id, kind: "screenshot", name: `Inspected – ${pg.title || pg.url}`.slice(0, 110), buf: pg.shot.buffer, meta: { source: "inspection", url: pg.url, elements: pg.shot.elements.map((e) => ({ id: e.id, text: e.text, tag: e.tag, box: e.box })) } });
        const { shot, ...rest } = pg; pages.push({ ...rest, pageIndex: i, assetId: a.id });
      }
      if (!pages.length) throw new Error(insp.broken[0]?.error || `The start page could not be loaded${insp.broken[0]?.status ? ` (HTTP ${insp.broken[0].status})` : ""}`);
      const inspection = { startUrl: insp.startUrl, pages, broken: insp.broken, links: insp.links, captcha: pages.some((x) => x.captcha), loginDetected: pages.some((x) => x.hasLogin) };
      const { plan, generator, warning } = await proposePlan({ inspection, project: p, allowedHosts: hosts, hasCredentials: false });
      const [u2] = await db.update(walkthroughs).set({ inspection, plan: { ...plan, generator, warning }, status: "planned", updatedAt: new Date() }).where(eq(walkthroughs.id, w.id)).returning();
      await logActivity(p.id, c.user.id, "walkthrough", `Inspected ${u.hostname}: ${pages.length} page(s), ${insp.broken.length} broken/inaccessible`);
      return { walkthrough: publicWt(u2) };
    } catch (e) {
      await db.update(walkthroughs).set({ status: "failed", error: String(e.message).slice(0, 400), updatedAt: new Date() }).where(eq(walkthroughs.id, w.id));
      if (/browserType\.launch|Executable doesn't exist|error while loading shared libraries/i.test(String(e.message))) throw new ApiError(503, "Chromium could not start on this server (missing browser or system libraries). Run `npx playwright install chromium` and `npx playwright install-deps chromium`, or use the manual Recordings studio.", "playwright_unavailable");
      throw e instanceof ApiError ? e : new ApiError(502, `Website inspection failed: ${String(e.message).split("\n")[0]}`, "inspection_failed");
    }
  }, { limit: ["browser", 6, 60_000] }),
  r("PUT", "/walkthroughs/:id/plan", async (c) => {
    const w = await ownedWalkthrough(c.user, c.params.id);
    if (!["planned", "approved", "completed", "partial", "failed", "cancelled"].includes(w.status)) throw new ApiError(409, "Walkthrough is busy", "invalid_state");
    const b = parse({ plan: v.obj() }, await c.json());
    const plan = validatePlan(b.plan, w.inspection, w.allowedHosts);
    if (!plan.workflows.length) throw new ApiError(422, "The plan has no valid workflows. Steps must reference pages and elements found during inspection.", "validation_error", plan.dropped);
    const [u] = await db.update(walkthroughs).set({ plan: { ...plan, generator: w.plan?.generator }, status: "planned", updatedAt: new Date() }).where(eq(walkthroughs.id, w.id)).returning();
    return { walkthrough: publicWt(u), dropped: plan.dropped };
  }),
  r("POST", "/walkthroughs/:id/approve", async (c) => {
    const w = await ownedWalkthrough(c.user, c.params.id);
    if (!w.plan?.workflows?.length) throw new ApiError(409, "There is no plan to approve", "invalid_state");
    const b = parse({ useCredentials: v.bool({ default: false }), consentToCredentials: v.bool({ default: false }), loginUrl: v.url({ optional: true }), username: v.str({ max: 200, optional: true, trim: false }), password: v.str({ max: 300, optional: true, trim: false }) }, await c.json());
    let enc = null;
    if (b.useCredentials) {
      if (!b.consentToCredentials) throw new ApiError(422, "You must explicitly approve using these credentials", "consent_required");
      if (!b.username || !b.password) throw new ApiError(422, "Username and password are required", "validation_error");
      const loginUrl = b.loginUrl || w.url; await assertPublicUrl(loginUrl);
      const { hostAllowed } = await import("../lib/ssrf.js");
      if (!hostAllowed(loginUrl, w.allowedHosts)) throw new ApiError(422, "Login URL must be on an approved domain", "validation_error");
      enc = encryptSecret(JSON.stringify({ loginUrl, username: b.username, password: b.password }));
    }
    const [u] = await db.update(walkthroughs).set({ status: "approved", credentialsEnc: enc, credentialsApproved: !!enc, updatedAt: new Date() }).where(eq(walkthroughs.id, w.id)).returning();
    return { walkthrough: publicWt(u) };
  }),
  r("POST", "/walkthroughs/:id/run", async (c) => {
    const w = await ownedWalkthrough(c.user, c.params.id);
    if (w.status !== "approved") throw new ApiError(409, "Approve the plan before running the browser agent", "not_approved");
    const job = await enqueueJob({ userId: c.user.id, projectId: w.projectId, type: "walkthrough", label: `Walkthrough: ${new URL(w.url).hostname}`, params: { walkthroughId: w.id } });
    await db.update(walkthroughs).set({ status: "running", updatedAt: new Date() }).where(eq(walkthroughs.id, w.id));
    return { job };
  }, { limit: ["browser", 6, 60_000] }),
];
