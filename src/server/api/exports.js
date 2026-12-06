import fs from "node:fs";
import { and, eq, desc, inArray } from "drizzle-orm";
import { db, drafts, versions, jobs, assets, voiceovers, projects } from "../../db/index.js";
import { r, ApiError } from "../lib/http.js";
import { v, parse } from "../lib/validate.js";
import { ownedDraft, ownedVersion, ownedJob } from "../lib/access.js";
import { enqueueJob, registerJobHandler, cancelJob, retryJob } from "../lib/jobs.js";
import { renderTimeline, RESOLUTIONS } from "../services/video_renderer.js";
import { workDir, newKey, prepareKeyPath, registerFile } from "../services/storage_service.js";
import { PROVIDER_LABEL, defaultModel, defaultProvider, isConfigured, synthesizeVoice } from "../services/voice_service.js";
import { storeAsset } from "../services/recording_service.js";
import { generateSubtitles } from "../services/subtitle_service.js";
import { loadAssetsForRender, timelineAssetIds, logActivity } from "./util.js";

/** Scenes whose narration was shortened for a platform need new audio; generated with the project's last-used voice settings. */
async function ensureVoices(timeline, { projectId, userId, ctx }) {
  const missing = timeline.scenes.filter((s) => s.voiceStale && s.narration);
  if (!missing.length) return false;
  const [last] = await db.select().from(voiceovers).where(and(eq(voiceovers.projectId, projectId), eq(voiceovers.status, "completed"))).orderBy(desc(voiceovers.createdAt)).limit(1);
  // Reuse the provider and voice of the latest voiceover when that provider is still configured; otherwise the server default.
  const provider = last && isConfigured(last.provider) ? last.provider : defaultProvider();
  const sameProvider = last?.provider === provider;
  const cfg = { provider, model: sameProvider && last.model && last.model !== "mock" ? last.model : defaultModel(provider), voice: sameProvider ? last.voice : (provider === "gnani" ? "Shivani" : last?.voice || "21m00Tcm4TlvDq8ikWAM"), language: last?.language || "en-IN", speed: sameProvider ? last.speed || 1 : 1 };
  let i = 0;
  for (const s of missing) {
    ctx.log(`Generating narration audio for adapted scene “${s.title}” (${PROVIDER_LABEL[provider]})`);
    const out = await synthesizeVoice({ text: s.narration, ...cfg });
    const a = await storeAsset({ user: { id: userId }, projectId, kind: "audio", name: `Adapted voiceover – ${s.title}.wav`, buf: out.audio, sceneId: s.id, meta: { provider: out.provider, isMock: out.isMock, adapted: true } });
    s.voice = { assetId: a.id, duration: a.durationSec || out.durationSec, offset: 0, isMock: out.isMock };
    s.duration = Math.round(((s.voice.duration || s.duration) + 0.4) * 10) / 10; s.voiceStale = false;
    ctx.progress(2 + (++i / missing.length) * 6);
  }
  return true;
}

registerJobHandler("render", async ({ draftId, versionId, resolution }, ctx) => {
  const userId = ctx.job.userId;
  const [draft] = await db.select().from(drafts).where(eq(drafts.id, draftId)).limit(1);
  if (!draft) throw new Error("Draft no longer exists");
  if (draft.status !== "approved") throw new Error("Draft is no longer approved — approve it again before rendering");
  let timeline = JSON.parse(JSON.stringify(draft.timeline)); let platform = "master"; let label = draft.name;
  if (versionId) { const [ver] = await db.select().from(versions).where(eq(versions.id, versionId)).limit(1); if (!ver) throw new Error("Version no longer exists"); if (ver.status !== "approved") throw new Error(`Version “${ver.label}” is not approved — approve it again before rendering`); timeline = JSON.parse(JSON.stringify(ver.timeline)); platform = ver.platform; label = `${draft.name} · ${ver.label}`; }
  else if (resolution && RESOLUTIONS[resolution]) { [timeline.width, timeline.height] = RESOLUTIONS[resolution]; }
  const projectId = draft.projectId;
  const regenerated = await ensureVoices(timeline, { projectId, userId, ctx });
  if (regenerated) timeline.subtitles.captions = generateSubtitles(timeline, { maxChars: timeline.subtitles?.maxChars || 42 });
  const assetMap = await loadAssetsForRender(projectId, timelineAssetIds(timeline));
  const outKey = newKey(projectId, "export", "mp4");
  const outPath = await prepareKeyPath(outKey);
  const wd = await workDir(`render-${ctx.job.id}`);
  ctx.log(`Rendering ${timeline.width}x${timeline.height} (${platform}) — ${timeline.scenes.length} scenes`);
  try {
    const res = await renderTimeline({ timeline, resolveAsset: (id) => assetMap.get(id) || null, outPath, workDir: wd, signal: ctx.signal, onChild: ctx.onChild, onProgress: ctx.progress, onLog: ctx.log });
    await registerFile(outKey, "video/mp4");
    const mockVoice = timeline.scenes.some((s) => s.voice?.isMock);
    const [asset] = await db.insert(assets).values({ projectId, userId, kind: "export", name: `${label}.mp4`.slice(0, 120), storageKey: outKey, mime: "video/mp4", size: res.size, durationSec: res.duration, width: res.width, height: res.height, hasAudio: res.hasAudio, meta: { draftId, versionId: versionId || null, platform, warnings: res.warnings, mockVoiceover: mockVoice, renderedAt: new Date().toISOString() } }).returning();
    ctx.log(`Done: ${(res.size / 1048576).toFixed(1)} MB, ${res.duration.toFixed(1)}s${mockVoice ? " (contains MOCK voiceover)" : ""}`);
    await logActivity(projectId, userId, "export", `Rendered ${platform} export “${label}” (${res.width}x${res.height}, ${Math.round(res.duration)}s)`);
    return { assetId: asset.id };
  } catch (e) {
    fs.rmSync(outPath, { force: true }); fs.rmSync(wd, { recursive: true, force: true });
    throw e;
  } finally {
    // Intermediate segments are never needed after the job ends; the registered export file lives under its own storage key.
    fs.rmSync(wd, { recursive: true, force: true });
  }
});

const shapeJob = (j, nm = {}, am = {}) => ({ id: j.id, type: j.type, label: j.label, status: j.status, progress: j.progress, error: j.error, log: j.log, projectId: j.projectId, projectName: nm[j.projectId], params: j.params, createdAt: j.createdAt, startedAt: j.startedAt, finishedAt: j.finishedAt, resultAssetId: j.resultAssetId, result: j.resultAssetId && am[j.resultAssetId] ? { id: j.resultAssetId, url: `/api/assets/${j.resultAssetId}/file`, size: am[j.resultAssetId].size, durationSec: am[j.resultAssetId].durationSec, width: am[j.resultAssetId].width, height: am[j.resultAssetId].height, platform: am[j.resultAssetId].meta?.platform, mockVoiceover: !!am[j.resultAssetId].meta?.mockVoiceover, warnings: am[j.resultAssetId].meta?.warnings || [] } : null });

export const exportRoutes = [
  r("POST", "/exports", async (c) => {
    const b = parse({ draftId: v.uuid(), versionIds: v.arr({ max: 8, optional: true }), master: v.bool({ default: false }), resolution: v.oneOf(Object.keys(RESOLUTIONS), { default: "1920x1080" }) }, await c.json());
    const d = await ownedDraft(c.user, b.draftId);
    if (d.status !== "approved") throw new ApiError(409, "Approve the video draft before exporting. Exports are never produced from unapproved drafts.", "draft_not_approved");
    const created = [];
    if (b.master || !(b.versionIds || []).length) created.push(await enqueueJob({ userId: c.user.id, projectId: d.projectId, type: "render", label: `${d.name} · master ${b.resolution}`, params: { draftId: d.id, resolution: b.resolution } }));
    for (const vid of b.versionIds || []) {
      const ver = await ownedVersion(c.user, vid);
      if (ver.draftId !== d.id) throw new ApiError(404, "Version not found", "not_found");
      if (ver.status !== "approved") throw new ApiError(409, `Approve the “${ver.label}” version before exporting it. Editing a version resets its approval.`, "version_not_approved");
      created.push(await enqueueJob({ userId: c.user.id, projectId: d.projectId, type: "render", label: `${d.name} · ${ver.label}`, params: { draftId: d.id, versionId: ver.id } }));
    }
    return { jobs: created.map((j) => shapeJob(j)) };
  }, { limit: ["render", 20, 60_000] }),
  r("GET", "/jobs", async (c) => {
    const conds = [eq(jobs.userId, c.user.id)];
    if (c.query.type) conds.push(eq(jobs.type, c.query.type));
    if (c.query.projectId) conds.push(eq(jobs.projectId, c.query.projectId));
    const rows = await db.select().from(jobs).where(and(...conds)).orderBy(desc(jobs.createdAt)).limit(100);
    const pids = [...new Set(rows.map((j) => j.projectId).filter(Boolean))], aids = rows.map((j) => j.resultAssetId).filter(Boolean);
    const nm = pids.length ? Object.fromEntries((await db.select({ id: projects.id, name: projects.name }).from(projects).where(inArray(projects.id, pids))).map((p) => [p.id, p.name])) : {};
    const am = aids.length ? Object.fromEntries((await db.select().from(assets).where(inArray(assets.id, aids))).map((a) => [a.id, a])) : {};
    return { jobs: rows.map((j) => shapeJob(j, nm, am)) };
  }),
  r("GET", "/jobs/:id", async (c) => {
    const j = await ownedJob(c.user, c.params.id);
    const am = j.resultAssetId ? Object.fromEntries((await db.select().from(assets).where(eq(assets.id, j.resultAssetId))).map((a) => [a.id, a])) : {};
    return { job: shapeJob(j, {}, am) };
  }),
  r("POST", "/jobs/:id/cancel", async (c) => { const j = await ownedJob(c.user, c.params.id); if (!["queued", "running"].includes(j.status)) throw new ApiError(409, "Job is not active", "invalid_state"); await cancelJob(j.id); return { ok: true }; }),
  r("POST", "/jobs/:id/retry", async (c) => { const j = await ownedJob(c.user, c.params.id); if (!["failed", "cancelled"].includes(j.status)) throw new ApiError(409, "Only failed or cancelled jobs can be retried", "invalid_state"); return { job: shapeJob(await retryJob(j)) }; }),
  r("DELETE", "/jobs/:id", async (c) => { const j = await ownedJob(c.user, c.params.id); if (["queued", "running"].includes(j.status)) throw new ApiError(409, "Cancel the job first", "invalid_state"); await db.delete(jobs).where(eq(jobs.id, j.id)); return { ok: true }; }),
];
