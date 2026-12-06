import { and, eq, desc } from "drizzle-orm";
import { db, scripts, voiceovers } from "../../db/index.js";
import { r, ApiError } from "../lib/http.js";
import { v, parse } from "../lib/validate.js";
import { ownedProject, ownedScript } from "../lib/access.js";
import { FORMATS, TONES, generateScript, regenerateScene, normalizeScenes } from "../services/script_generator.js";
import { MODELS, LANGUAGES } from "../services/gnani_service.js";
import { ELEVEN_MODELS, listElevenVoices } from "../services/elevenlabs_service.js";
import { PROVIDERS, PROVIDER_LABEL, defaultModel, defaultProvider, isConfigured, resolveProvider, synthesizeVoice, validateFor } from "../services/voice_service.js";
import { storeAsset } from "../services/recording_service.js";
import { config } from "../lib/config.js";
import { logActivity } from "./util.js";

const gen = { format: v.oneOf(Object.keys(FORMATS), { default: "walkthrough" }), tone: v.oneOf(TONES, { default: "professional" }), targetSeconds: v.num({ min: 20, max: 600, int: true, default: 90 }) };
const needAnalysis = (p) => { if (!p.analysis) throw new ApiError(409, "Analyze the project first (AI Analyzer) before generating a script", "analysis_required"); };

export const scriptRoutes = [
  r("GET", "/script/options", async () => ({ formats: Object.entries(FORMATS).map(([id, f]) => ({ id, label: f.label, roles: f.roles })), tones: TONES })),
  r("GET", "/projects/:id/scripts", async (c) => { const p = await ownedProject(c.user, c.params.id); return { scripts: await db.select().from(scripts).where(eq(scripts.projectId, p.id)).orderBy(desc(scripts.updatedAt)) }; }),
  r("POST", "/projects/:id/scripts", async (c) => {
    const p = await ownedProject(c.user, c.params.id); needAnalysis(p);
    const b = parse(gen, await c.json());
    const out = await generateScript({ project: p, analysis: p.analysis, ...b });
    const [s] = await db.insert(scripts).values({ projectId: p.id, title: out.title, format: b.format, tone: b.tone, targetSeconds: b.targetSeconds, scenes: out.scenes, generator: out.generator }).returning();
    await logActivity(p.id, c.user.id, "script", `Generated ${FORMATS[b.format].label} script (${out.scenes.length} scenes, ${out.generator})`);
    return { script: s, warning: out.warning };
  }, { limit: ["ai", 20, 60_000] }),
  r("GET", "/scripts/:id", async (c) => ({ script: await ownedScript(c.user, c.params.id) })),
  r("PUT", "/scripts/:id", async (c) => {
    const s = await ownedScript(c.user, c.params.id);
    const b = parse({ title: v.str({ max: 150, optional: true }), tone: v.oneOf(TONES, { optional: true }), targetSeconds: v.num({ min: 20, max: 600, int: true, optional: true }), format: v.oneOf(Object.keys(FORMATS), { optional: true }), scenes: v.arr({ max: 40, optional: true }) }, await c.json());
    const patch = { ...b, updatedAt: new Date(), status: "draft", approvedAt: null }; // any edit invalidates approval
    if (b.scenes) patch.scenes = normalizeScenes(b.scenes);
    if (b.scenes && !patch.scenes.length) throw new ApiError(422, "A script needs at least one scene with narration", "validation_error");
    const [u] = await db.update(scripts).set(patch).where(eq(scripts.id, s.id)).returning();
    return { script: u };
  }),
  r("DELETE", "/scripts/:id", async (c) => { const s = await ownedScript(c.user, c.params.id); await db.delete(scripts).where(eq(scripts.id, s.id)); return { ok: true }; }),
  r("POST", "/scripts/:id/approve", async (c) => {
    const s = await ownedScript(c.user, c.params.id);
    if (!s.scenes.length) throw new ApiError(409, "Cannot approve an empty script", "empty");
    const [u] = await db.update(scripts).set({ status: "approved", approvedAt: new Date() }).where(eq(scripts.id, s.id)).returning();
    await logActivity(s.projectId, c.user.id, "script", `Approved script “${s.title}”`);
    return { script: u };
  }),
  r("POST", "/scripts/:id/regenerate", async (c) => {
    const s = await ownedScript(c.user, c.params.id); const p = await ownedProject(c.user, s.projectId); needAnalysis(p);
    const b = parse({ tone: v.oneOf(TONES, { optional: true }), targetSeconds: v.num({ min: 20, max: 600, int: true, optional: true }) }, await c.json().catch(() => ({})));
    const tone = b.tone || s.tone, targetSeconds = b.targetSeconds || s.targetSeconds;
    const out = await generateScript({ project: p, analysis: p.analysis, format: s.format, tone, targetSeconds });
    const [u] = await db.update(scripts).set({ scenes: out.scenes, title: out.title, tone, targetSeconds, generator: out.generator, status: "draft", approvedAt: null, updatedAt: new Date() }).where(eq(scripts.id, s.id)).returning();
    return { script: u, warning: out.warning };
  }, { limit: ["ai", 20, 60_000] }),
  r("POST", "/scripts/:id/scenes/:sceneId/regenerate", async (c) => {
    const s = await ownedScript(c.user, c.params.id); const p = await ownedProject(c.user, s.projectId); needAnalysis(p);
    if (!s.scenes.some((x) => x.id === c.params.sceneId)) throw new ApiError(404, "Scene not found", "not_found");
    const b = parse({ instruction: v.str({ max: 300, optional: true }) }, await c.json().catch(() => ({})));
    const out = await regenerateScene({ project: p, analysis: p.analysis, script: s, sceneId: c.params.sceneId, instruction: b.instruction });
    const scenes = s.scenes.map((x) => (x.id === c.params.sceneId ? out.scene : x));
    const [u] = await db.update(scripts).set({ scenes, status: "draft", approvedAt: null, updatedAt: new Date() }).where(eq(scripts.id, s.id)).returning();
    return { script: u, warning: out.warning };
  }, { limit: ["ai", 30, 60_000] }),

  /* ---------------- Voice Studio ---------------- */
  r("GET", "/voice/catalog", async () => {
    const def = defaultProvider(); const eleven = await listElevenVoices();
    const elevenModels = Object.entries(ELEVEN_MODELS).map(([id, m]) => ({ id, label: m.label, speed: m.speed, voices: eleven.voices }));
    const gnaniModels = Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label, speed: m.speed, voices: m.voices }));
    const providers = [
      { id: "gnani", label: PROVIDER_LABEL.gnani, configured: isConfigured("gnani"), defaultModel: defaultModel("gnani"), models: gnaniModels, languages: LANGUAGES, hasLanguage: true, note: "" },
      { id: "elevenlabs", label: PROVIDER_LABEL.elevenlabs, configured: isConfigured("elevenlabs"), defaultModel: defaultModel("elevenlabs"), models: elevenModels, languages: [], hasLanguage: false, note: isConfigured("elevenlabs") ? eleven.note : "" },
    ];
    const notice = def === "mock" ? "No voice provider key is set (GNANI_API_KEY or ELEVENLABS_API_KEY), so audio is generated by a MOCK provider (tone blips timed to the text). It is NOT real speech." : `Audio is generated by the ${PROVIDER_LABEL[def]} Text-to-Speech API.`;
    // `provider`, `configured`, `models` and `languages` keep their original meaning (the default provider) for older clients.
    const d = providers.find((p) => p.id === def) || providers[0];
    return { provider: def, defaultProvider: def, configured: def !== "mock", providers, defaultModel: d.defaultModel, models: d.models, languages: d.languages, notice };
  }),
  r("POST", "/voice/preview", async (c) => {
    const b = parse({ text: v.str({ min: 1, max: 400 }), provider: v.str({ max: 12, optional: true }), model: v.str({ max: 40, optional: true }), voice: v.str({ max: 40 }), language: v.str({ max: 8, default: "en-IN" }), speed: v.num({ min: 0.5, max: 2, default: 1 }) }, await c.json());
    const provider = resolveProvider(b.provider); const params = { ...b, provider, model: b.model || defaultModel(provider) };
    if (provider !== "mock") validateFor(provider, params);
    const out = await synthesizeVoice(params);
    return new Response(out.audio, { headers: { "content-type": "audio/wav", "x-voice-provider": out.provider, "cache-control": "no-store" } });
  }, { limit: ["tts", 30, 60_000] }),
  r("GET", "/scripts/:id/voiceovers", async (c) => {
    const s = await ownedScript(c.user, c.params.id);
    const rows = await db.select().from(voiceovers).where(eq(voiceovers.scriptId, s.id)).orderBy(desc(voiceovers.createdAt));
    const narr = Object.fromEntries(s.scenes.map((x) => [x.id, x.narration]));
    return { voiceovers: rows.map((x) => ({ ...x, stale: x.active && narr[x.sceneId] !== undefined && narr[x.sceneId] !== x.text, url: x.assetId ? `/api/assets/${x.assetId}/file` : null })) };
  }),
  r("POST", "/scripts/:id/voiceover", async (c) => {
    const s = await ownedScript(c.user, c.params.id);
    if (s.status !== "approved") throw new ApiError(409, "Approve the script before generating voiceover", "script_not_approved");
    const b = parse({ sceneIds: v.arr({ max: 40, optional: true }), provider: v.str({ max: 12, optional: true }), model: v.str({ max: 40, optional: true }), voice: v.str({ max: 40 }), language: v.str({ max: 8, default: "en-IN" }), speed: v.num({ min: 0.5, max: 2, default: 1 }) }, await c.json());
    const provider = resolveProvider(b.provider); b.model = b.model || defaultModel(provider);
    validateFor(provider === "mock" ? "gnani" : provider, { ...b, provider });
    const targets = s.scenes.filter((x) => !b.sceneIds || b.sceneIds.includes(x.id));
    if (!targets.length) throw new ApiError(422, "No matching scenes", "validation_error");
    const results = [];
    for (const sc of targets) {
      try {
        const out = await synthesizeVoice({ text: sc.narration, provider, model: b.model, voice: b.voice, language: b.language, speed: b.speed });
        const asset = await storeAsset({ user: c.user, projectId: s.projectId, kind: "audio", name: `Voiceover – ${sc.title}.wav`, buf: out.audio, sceneId: sc.id, meta: { provider: out.provider, isMock: out.isMock, voice: b.voice } });
        await db.update(voiceovers).set({ active: false }).where(and(eq(voiceovers.scriptId, s.id), eq(voiceovers.sceneId, sc.id)));
        const [row] = await db.insert(voiceovers).values({ projectId: s.projectId, scriptId: s.id, sceneId: sc.id, assetId: asset.id, provider: out.provider, isMock: out.isMock, model: out.model, voice: b.voice, language: b.language, speed: b.speed, text: sc.narration, durationSec: asset.durationSec ?? out.durationSec }).returning();
        results.push({ sceneId: sc.id, ok: true, voiceover: { ...row, url: `/api/assets/${asset.id}/file` } });
      } catch (e) {
        const msg = e.message || "Generation failed";
        await db.insert(voiceovers).values({ projectId: s.projectId, scriptId: s.id, sceneId: sc.id, provider, isMock: provider === "mock", model: b.model, voice: b.voice, language: b.language, speed: b.speed, text: sc.narration, status: "failed", error: msg.slice(0, 500), active: false });
        results.push({ sceneId: sc.id, ok: false, error: msg });
        if ([401, 402, 403].includes(e.status) || [401, 402, 403].includes(e.details?.upstream)) break; // credentials/credit problems affect every scene
      }
    }
    await logActivity(s.projectId, c.user.id, "voice", `Voiceover: ${results.filter((x) => x.ok).length}/${results.length} scene(s) generated (${PROVIDER_LABEL[provider]})`);
    return { results, provider };
  }, { limit: ["tts", 10, 60_000] }),
  r("PUT", "/voiceovers/:id/activate", async (c) => {
    const [vo] = await db.select().from(voiceovers).where(eq(voiceovers.id, c.params.id)).limit(1);
    if (!vo) throw new ApiError(404, "Voiceover not found", "not_found");
    await ownedProject(c.user, vo.projectId);
    if (vo.status !== "completed") throw new ApiError(409, "Only completed generations can be activated", "invalid_state");
    await db.update(voiceovers).set({ active: false }).where(and(eq(voiceovers.scriptId, vo.scriptId), eq(voiceovers.sceneId, vo.sceneId)));
    await db.update(voiceovers).set({ active: true }).where(eq(voiceovers.id, vo.id));
    return { ok: true };
  }),
];
