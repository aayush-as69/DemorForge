import { and, eq, desc } from "drizzle-orm";
import { db, drafts, versions, voiceovers, assets, scripts, projects } from "../../db/index.js";
import { r, ApiError } from "../lib/http.js";
import { v, parse } from "../lib/validate.js";
import { ownedProject, ownedDraft, ownedVersion, ownedScript } from "../lib/access.js";
import { buildTimeline, splitScene } from "../services/timeline_service.js";
import { generateSubtitles, toSrt } from "../services/subtitle_service.js";
import { directStory, applyDirection } from "../services/story_director.js";
import { adaptTimeline, PLATFORMS } from "../services/platform_adapter.js";
import { TEMPLATES, getTemplate } from "../services/templates.js";
import { logActivity } from "./util.js";

const loadAssets = async (projectId) => Object.fromEntries((await db.select().from(assets).where(eq(assets.projectId, projectId))).map((a) => [a.id, a]));
/** A platform version is derived from its draft: when the draft's content changes, every version's approval is no longer valid. */
const invalidateVersions = (draftId) => db.update(versions).set({ status: "draft", updatedAt: new Date() }).where(eq(versions.draftId, draftId));

const timelineSchema = (tl) => {
  if (!tl || typeof tl !== "object" || !Array.isArray(tl.scenes)) throw new ApiError(422, "timeline.scenes must be an array", "validation_error");
  if (tl.scenes.length > 80) throw new ApiError(422, "Too many scenes", "validation_error");
  if (JSON.stringify(tl).length > 2_000_000) throw new ApiError(413, "Timeline is too large", "too_large");
  tl.scenes.forEach((s) => { if (typeof s.id !== "string") throw new ApiError(422, "Every scene needs an id", "validation_error"); s.duration = Math.min(300, Math.max(1, Number(s.duration) || 5)); });
  return tl;
};
const analysisOf = async (projectId) => (await db.select({ a: projects.analysis }).from(projects).where(eq(projects.id, projectId)).limit(1))[0]?.a;

export const draftRoutes = [
  r("GET", "/templates", async () => ({ templates: TEMPLATES })),
  r("GET", "/projects/:id/drafts", async (c) => { const p = await ownedProject(c.user, c.params.id); const rows = await db.select().from(drafts).where(eq(drafts.projectId, p.id)).orderBy(desc(drafts.updatedAt)); return { drafts: rows.map(({ timeline, ...d }) => ({ ...d, sceneCount: timeline.scenes?.length || 0, duration: (timeline.scenes || []).reduce((n, s) => n + s.duration, 0), width: timeline.width, height: timeline.height })) }; }),
  r("POST", "/projects/:id/drafts", async (c) => {
    const p = await ownedProject(c.user, c.params.id);
    const b = parse({ scriptId: v.uuid(), name: v.str({ max: 120, optional: true }), templateId: v.str({ max: 40, default: p.templateId }), resolution: v.oneOf(["1920x1080", "1280x720", "1080x1920", "1080x1080"], { default: "1920x1080" }) }, await c.json());
    const s = await ownedScript(c.user, b.scriptId);
    if (s.projectId !== p.id) throw new ApiError(404, "Script not found", "not_found");
    if (s.status !== "approved") throw new ApiError(409, "Approve the script before creating a video draft", "script_not_approved");
    const vos = await db.select().from(voiceovers).where(and(eq(voiceovers.scriptId, s.id), eq(voiceovers.active, true), eq(voiceovers.status, "completed")));
    const aById = await loadAssets(p.id);
    const voiceByScene = Object.fromEntries(vos.filter((x) => aById[x.assetId]).map((x) => [x.sceneId, { assetId: x.assetId, durationSec: aById[x.assetId].durationSec || x.durationSec, isMock: x.isMock }]));
    const vis = Object.values(aById).filter((a) => a.sceneId && ["screenshot", "recording", "image", "mockup", "diagram"].includes(a.kind)).sort((a, z) => +new Date(z.createdAt) - +new Date(a.createdAt));
    const visualByScene = {};
    for (const a of vis) { const cur = visualByScene[a.sceneId]; if (!cur || (a.kind === "recording" && aById[cur].kind !== "recording")) visualByScene[a.sceneId] = a.id; }
    const [w, h] = b.resolution.split("x").map(Number);
    const timeline = buildTimeline({ script: s, project: p, voiceByScene, visualByScene, assetsById: aById, templateId: getTemplate(b.templateId).id, aspect: w > h ? "16:9" : w < h ? "9:16" : "1:1", width: w, height: h });
    const [d] = await db.insert(drafts).values({ projectId: p.id, scriptId: s.id, name: b.name || `${s.title} – draft`, templateId: timeline.templateId, timeline }).returning();
    await logActivity(p.id, c.user.id, "draft", `Created video draft “${d.name}” (${timeline.scenes.length} scenes, ${Object.keys(voiceByScene).length} with voiceover, ${Object.keys(visualByScene).length} with visuals)`);
    return { draft: d };
  }),
  r("GET", "/drafts/:id", async (c) => { const d = await ownedDraft(c.user, c.params.id); const rows = await db.select().from(assets).where(eq(assets.projectId, d.projectId)); return { draft: d, assets: rows.map((a) => ({ id: a.id, kind: a.kind, name: a.name, mime: a.mime, durationSec: a.durationSec, width: a.width, height: a.height, hasAudio: a.hasAudio, sceneId: a.sceneId, meta: a.meta, url: `/api/assets/${a.id}/file` })) }; }),
  r("PUT", "/drafts/:id", async (c) => {
    const d = await ownedDraft(c.user, c.params.id);
    const b = parse({ name: v.str({ max: 120, optional: true }), timeline: v.obj({ optional: true }) }, await c.json());
    const patch = { updatedAt: new Date() };
    if (b.name) patch.name = b.name;
    if (b.timeline) { patch.timeline = timelineSchema(b.timeline); patch.templateId = getTemplate(b.timeline.templateId).id; patch.status = "draft"; patch.approvedAt = null; }
    const [u] = await db.update(drafts).set(patch).where(eq(drafts.id, d.id)).returning();
    if (b.timeline) await invalidateVersions(d.id);
    return { draft: u };
  }),
  r("DELETE", "/drafts/:id", async (c) => { const d = await ownedDraft(c.user, c.params.id); await db.delete(drafts).where(eq(drafts.id, d.id)); return { ok: true }; }),
  r("POST", "/drafts/:id/approve", async (c) => {
    const d = await ownedDraft(c.user, c.params.id);
    if (!d.timeline.scenes?.length) throw new ApiError(409, "Nothing to approve", "empty");
    if (d.scriptId) { const [s] = await db.select().from(scripts).where(eq(scripts.id, d.scriptId)).limit(1); if (s && s.status !== "approved") throw new ApiError(409, "The underlying script has unapproved edits. Re-approve the script first.", "script_not_approved"); }
    const [u] = await db.update(drafts).set({ status: "approved", approvedAt: new Date() }).where(eq(drafts.id, d.id)).returning();
    await logActivity(d.projectId, c.user.id, "draft", `Approved draft “${d.name}” for export`);
    return { draft: u };
  }),
  r("POST", "/drafts/:id/split", async (c) => {
    const d = await ownedDraft(c.user, c.params.id);
    const b = parse({ sceneId: v.str({ max: 40 }), at: v.num({ min: 0.5, max: 300 }) }, await c.json());
    try { const tl = splitScene(JSON.parse(JSON.stringify(d.timeline)), b.sceneId, b.at); const [u] = await db.update(drafts).set({ timeline: tl, updatedAt: new Date(), status: "draft", approvedAt: null }).where(eq(drafts.id, d.id)).returning(); await invalidateVersions(d.id); return { draft: u }; }
    catch (e) { throw new ApiError(422, e.message, "validation_error"); }
  }),
  /* ---- subtitles ---- */
  r("POST", "/drafts/:id/subtitles/generate", async (c) => {
    const d = await ownedDraft(c.user, c.params.id); const tl = d.timeline;
    const b = parse({ maxChars: v.num({ min: 12, max: 80, int: true, default: tl.subtitles?.maxChars || 42 }) }, await c.json().catch(() => ({})));
    tl.subtitles = { ...(tl.subtitles || {}), maxChars: b.maxChars, captions: generateSubtitles(tl, { maxChars: b.maxChars }) };
    const [u] = await db.update(drafts).set({ timeline: tl, updatedAt: new Date() }).where(eq(drafts.id, d.id)).returning();
    return { draft: u, method: "Scene narration aligned across the measured duration of each scene's voiceover (estimated word timing, editable)." };
  }),
  r("GET", "/drafts/:id/srt", async (c) => {
    const d = await ownedDraft(c.user, c.params.id);
    const intro = d.timeline.intro?.enabled !== false ? Number(d.timeline.intro?.seconds ?? getTemplate(d.templateId).intro.seconds) : 0;
    return new Response(toSrt(d.timeline, intro), { headers: { "content-type": "application/x-subrip; charset=utf-8", "content-disposition": `attachment; filename="${d.name.replace(/[^\w.-]+/g, "_")}.srt"` } });
  }),
  /* ---- AI director ---- */
  r("POST", "/drafts/:id/director", async (c) => {
    const d = await ownedDraft(c.user, c.params.id);
    const b = parse({ audience: v.str({ max: 200, optional: true }), style: v.str({ max: 60, default: "professional" }) }, await c.json().catch(() => ({})));
    const out = await directStory({ scenes: d.timeline.scenes, assetsById: await loadAssets(d.projectId), analysis: await analysisOf(d.projectId), ...b });
    const direction = { plan: out.plan, generator: out.generator, warning: out.warning, generatedAt: new Date().toISOString() };
    const [u] = await db.update(drafts).set({ direction, updatedAt: new Date() }).where(eq(drafts.id, d.id)).returning();
    return { draft: u };
  }, { limit: ["ai", 20, 60_000] }),
  r("PUT", "/drafts/:id/direction", async (c) => {
    const d = await ownedDraft(c.user, c.params.id);
    const b = parse({ plan: v.arr({ max: 80 }) }, await c.json());
    const known = new Set(d.timeline.scenes.map((s) => s.id));
    const plan = b.plan.filter((x) => known.has(x.sceneId)).map((x) => ({ ...x, status: ["approved", "rejected", "proposed"].includes(x.status) ? x.status : "proposed", highlights: (x.highlights || []).slice(0, 2), overlays: (x.overlays || []).slice(0, 2) }));
    const [u] = await db.update(drafts).set({ direction: { ...(d.direction || {}), plan }, updatedAt: new Date() }).where(eq(drafts.id, d.id)).returning();
    return { draft: u };
  }),
  r("POST", "/drafts/:id/direction/apply", async (c) => {
    const d = await ownedDraft(c.user, c.params.id);
    if (!d.direction?.plan) throw new ApiError(409, "Generate a direction plan first", "invalid_state");
    const tl = applyDirection(JSON.parse(JSON.stringify(d.timeline)), d.direction);
    const [u] = await db.update(drafts).set({ timeline: tl, status: "draft", approvedAt: null, updatedAt: new Date() }).where(eq(drafts.id, d.id)).returning();
    await invalidateVersions(d.id);
    await logActivity(d.projectId, c.user.id, "director", `Applied ${d.direction.plan.filter((x) => x.status === "approved").length} approved visual treatment(s)`);
    return { draft: u };
  }),
  /* ---- platform versions ---- */
  r("GET", "/platforms", async () => ({ platforms: Object.entries(PLATFORMS).map(([id, p]) => ({ id, label: p.label, width: p.width, height: p.height, maxSeconds: p.maxSeconds })) })),
  r("GET", "/drafts/:id/versions", async (c) => { const d = await ownedDraft(c.user, c.params.id); const rows = await db.select().from(versions).where(eq(versions.draftId, d.id)).orderBy(desc(versions.createdAt)); return { versions: rows }; }),
  r("POST", "/drafts/:id/versions", async (c) => {
    const d = await ownedDraft(c.user, c.params.id);
    const b = parse({ platforms: v.arr({ max: 6 }), custom: v.obj({ optional: true }) }, await c.json());
    const analysis = await analysisOf(d.projectId); const out = [];
    for (const platform of b.platforms) {
      if (!PLATFORMS[platform]) throw new ApiError(422, `Unknown platform ${platform}`, "validation_error");
      const ad = await adaptTimeline({ timeline: d.timeline, platform, custom: b.custom && { width: Number(b.custom.width) || 1280, height: Number(b.custom.height) || 720 }, analysis });
      await db.delete(versions).where(and(eq(versions.draftId, d.id), eq(versions.platform, platform)));
      const [row] = await db.insert(versions).values({ draftId: d.id, projectId: d.projectId, platform, label: ad.label, width: ad.width, height: ad.height, timeline: ad.timeline, generator: ad.generator, notes: ad.notes }).returning();
      out.push(row);
    }
    return { versions: out };
  }, { limit: ["ai", 20, 60_000] }),
  r("PUT", "/versions/:id", async (c) => {
    const ver = await ownedVersion(c.user, c.params.id);
    const b = parse({ timeline: v.obj({ optional: true }), status: v.oneOf(["draft", "approved"], { optional: true }) }, await c.json());
    const patch = { updatedAt: new Date() };
    if (b.timeline) { patch.timeline = timelineSchema(b.timeline); patch.status = "draft"; }
    if (b.status) {
      if (b.status === "approved") {
        const parent = await ownedDraft(c.user, ver.draftId);
        if (parent.status !== "approved") throw new ApiError(409, "Approve the master draft first — platform versions are derived from it.", "draft_not_approved");
        if (!(b.timeline ? b.timeline.scenes : ver.timeline.scenes)?.length) throw new ApiError(409, "Nothing to approve", "empty");
      }
      patch.status = b.status;
    }
    const [u] = await db.update(versions).set(patch).where(eq(versions.id, ver.id)).returning();
    return { version: u };
  }),
  r("DELETE", "/versions/:id", async (c) => { const ver = await ownedVersion(c.user, c.params.id); await db.delete(versions).where(eq(versions.id, ver.id)); return { ok: true }; }),
];
