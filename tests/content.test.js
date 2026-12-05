import test from "node:test";
import assert from "node:assert/strict";
import { parseRepoUrl, fetchRepoContext, extractEvidence, scoreFile } from "../src/server/services/github_service.js";
import { analyzeProject, normalizeAnalysis } from "../src/server/services/project_analyzer.js";
import { generateScript, heuristicScript, normalizeScenes, fitToTarget } from "../src/server/services/script_generator.js";
import { synthesizeGnani, synthesizeMock, splitText, validateVoiceParams, buildWav } from "../src/server/services/gnani_service.js";
import { generateSubtitles, toSrt, srtTime, alignCaptions } from "../src/server/services/subtitle_service.js";
import { buildTimeline, splitScene } from "../src/server/services/timeline_service.js";
import { directStory, applyDirection, matchElement } from "../src/server/services/story_director.js";
import { adaptTimeline, shortenNarration } from "../src/server/services/platform_adapter.js";
import { validatePlan } from "../src/server/services/website_analyzer.js";
import "./helpers.js";

const b64 = (s) => Buffer.from(s).toString("base64");
const fakeGithub = (url) => {
  const u = String(url); const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
  if (/\/repos\/o\/r$/.test(u)) return json({ full_name: "o/r", default_branch: "main", description: "Approval workflow tool", stargazers_count: 3, language: "TypeScript", topics: [] });
  if (u.endsWith("/readme")) return json({ content: b64("# R\n- Magic AI teleportation feature\n- Approvals dashboard") });
  if (u.includes("/git/trees/")) return json({ tree: [{ type: "blob", path: "package.json", size: 200 }, { type: "blob", path: "src/app/approvals/page.tsx", size: 300 }, { type: "blob", path: "src/app/api/approvals/route.ts", size: 300 }, { type: "blob", path: "src/db/schema.ts", size: 200 }, { type: "blob", path: "logo.png", size: 100 }] });
  if (u.includes("/contents/package.json")) return json({ encoding: "base64", content: b64(JSON.stringify({ dependencies: { next: "1", "drizzle-orm": "1", pg: "1" }, scripts: { dev: "next dev" } })) });
  if (u.includes("/contents/src/db/schema.ts")) return json({ encoding: "base64", content: b64('export const approvals = pgTable("approvals", {})') });
  if (u.includes("/contents/")) return json({ encoding: "base64", content: b64("export default function P(){}") });
  return json({ message: "nf" }, 404);
};

test("GitHub URL parsing", () => {
  assert.deepEqual(parseRepoUrl("https://github.com/o/r.git"), { owner: "o", repo: "r" });
  assert.throws(() => parseRepoUrl("https://evil.com/o/r")); assert.throws(() => parseRepoUrl("https://github.com/o"));
});
test("GitHub import extracts evidence from source, not README claims", async () => {
  const ctx = await fetchRepoContext("https://github.com/o/r", { fetchImpl: async (u) => fakeGithub(u), token: "t" });
  assert.deepEqual(ctx.frameworks.sort(), ["Drizzle ORM", "Next.js", "PostgreSQL"]);
  assert.ok(ctx.routes.some((r) => r.kind === "page" && r.path === "/approvals"));
  assert.ok(ctx.routes.some((r) => r.kind === "api" && r.path === "/api/approvals"));
  assert.ok(ctx.models.some((m) => m.name === "approvals"));
  assert.ok(!ctx.files.some((f) => f.path.endsWith(".png")));
  assert.ok(scoreFile("node_modules/x/index.js") < 0);
});
test("analysis keeps only evidence-backed features (no fabrication)", async () => {
  const ctx = await fetchRepoContext("https://github.com/o/r", { fetchImpl: async (u) => fakeGithub(u) });
  const out = await analyzeProject({ name: "r", description: "Approval workflow tool" }, ctx);
  assert.equal(out.generator, "heuristic");
  assert.ok(out.analysis.features.length >= 2);
  assert.ok(out.analysis.features.every((f) => f.evidence.length));
  assert.ok(!JSON.stringify(out.analysis).toLowerCase().includes("teleport"));
  const n = normalizeAnalysis({ features: [{ name: "Teleportation", description: "x", evidence: ["README.md"] }, { name: "Approvals", description: "y", evidence: ["src/app/approvals/page.tsx"] }] }, ctx);
  assert.equal(n.features.length, 1); assert.equal(n.droppedUnsupportedFeatures, 1);
});
const analysis = { summary: "Acme: A tool for approvals. It tracks every decision.", problem: "Teams lose accountability when approvals happen in chat.", audience: "Ops teams", features: [{ name: "Approval dashboard", description: "See pending approvals.", evidence: ["a"] }, { name: "Audit history", description: "Every change logged.", evidence: ["b"] }], architecture: "Detected stack: TypeScript, Next.js, PostgreSQL.", workflows: ["Visit /approvals"], usps: ["Full audit trail"], demoOpportunities: [] };
test("script generation: structured scenes, grounded, fits target", async () => {
  for (const format of ["hackathon", "walkthrough", "saas_promo", "portfolio", "architecture", "tutorial"]) {
    const out = await generateScript({ project: { name: "Acme" }, analysis, format, tone: "professional", targetSeconds: 90 });
    assert.ok(out.scenes.length >= 3, format);
    for (const s of out.scenes) for (const k of ["id", "title", "narration", "visual", "recording", "duration", "transition", "onScreenText"]) assert.ok(k in s, k);
  }
  const s = heuristicScript({ project: { name: "Acme" }, analysis, format: "hackathon", targetSeconds: 30 });
  assert.ok(fitToTarget(s, 30).reduce((n, x) => n + x.duration, 0) <= 40 || s.length <= 4);
  assert.equal(normalizeScenes([{ narration: "" }]).length, 0);
});
test("Gnani: request format follows the documented REST API (mocked)", async () => {
  let seen;
  const wav = buildWav(Buffer.alloc(48000), 24000);
  const fetchImpl = async (url, init) => { seen = { url, init, body: JSON.parse(init.body) }; return new Response(wav, { status: 200, headers: { "content-type": "audio/wav" } }); };
  const out = await synthesizeGnani({ text: "Hello there", voice: "Shivani", model: "timbre-v3.0", language: "en-IN", speed: 1 }, { fetchImpl, apiKey: "k", baseUrl: "https://api.vachana.ai", sleep: async () => {} });
  assert.equal(seen.url, "https://api.vachana.ai/api/v1/tts/inference");
  assert.equal(seen.init.headers["x-api-key-id"], "k");
  assert.equal(seen.body.model, "timbre-v3.0"); assert.equal(seen.body.audio_config.container, "wav"); assert.equal(seen.body.voice, "Shivani");
  assert.equal(out.provider, "gnani"); assert.equal(out.isMock, false); assert.ok(Math.abs(out.durationSec - 1) < 0.01);
});
test("Gnani: errors, rate-limit retry, validation, long-text chunking", async () => {
  const base = { text: "Hi", voice: "Shivani", model: "timbre-v3.0", language: "en-IN", speed: 1 };
  await assert.rejects(synthesizeGnani(base, { apiKey: "k", fetchImpl: async () => new Response(JSON.stringify({ detail: { message: "bad" } }), { status: 401 }) }), /API key is missing or invalid/);
  let n = 0; const wav = buildWav(Buffer.alloc(4800), 24000);
  const out = await synthesizeGnani(base, { apiKey: "k", sleep: async () => {}, fetchImpl: async () => (++n < 3 ? new Response("{}", { status: 429 }) : new Response(wav)) });
  assert.equal(n, 3); assert.ok(out.durationSec > 0);
  assert.throws(() => validateVoiceParams({ ...base, voice: "Nalini" }), /not in the timbre-v3.0/);
  assert.throws(() => validateVoiceParams({ ...base, speed: 1.5 }), /between 0.8 and 1.2/);
  assert.doesNotThrow(() => validateVoiceParams({ ...base, model: "timbre-v2.5", voice: "Nalini", language: "hi-IN", speed: 0.9 }));
  const parts = splitText("Sentence number one is here. ".repeat(200), 2000); assert.ok(parts.length > 1 && parts.every((p) => p.length <= 2000));
  let calls = 0; const o2 = await synthesizeGnani({ ...base, text: "A sentence here. ".repeat(300) }, { apiKey: "k", sleep: async () => {}, fetchImpl: async () => { calls++; return new Response(wav); } });
  assert.ok(calls > 1 && o2.durationSec > 0.09 * calls);
  assert.equal(synthesizeMock({ text: "x" }).isMock, true);
});
const script = { id: "s", scenes: [
  { id: "a1", title: "Hook", role: "hook", narration: "Approvals get lost in chat. Acme fixes that for every team. It keeps a record.", duration: 8, transition: "fade", onScreenText: "Acme" },
  { id: "a2", title: "Approval dashboard", role: "features", narration: "The approval dashboard shows every pending approval with its status.", duration: 6, transition: "cut" },
  { id: "a3", title: "Tech", role: "technology", narration: "Built with Next.js and PostgreSQL for reliability.", duration: 5, transition: "fade" },
  { id: "a4", title: "Close", role: "closing", narration: "That's Acme.", duration: 3, transition: "fade" }] };
const assetsById = { img1: { mime: "image/png", meta: { elements: [{ id: "e1", text: "Pending approvals", box: { x: 0.1, y: 0.2, w: 0.3, h: 0.1 } }, { id: "e2", text: "Audit history", box: { x: 0.5, y: 0.6, w: 0.3, h: 0.2 } }] } } };
const mkTl = () => buildTimeline({ script, project: { name: "Acme", description: "d" }, voiceByScene: { a1: { assetId: "v1", durationSec: 7.5 } }, visualByScene: { a2: "img1" }, assetsById });
test("subtitle generation aligns to voice duration; SRT export is valid", () => {
  const tl = mkTl(); const caps = tl.subtitles.captions;
  assert.ok(caps.length >= 4); const a1 = caps.filter((c) => c.sceneId === "a1");
  assert.ok(a1.at(-1).end <= 7.6 && a1[0].start >= 0 && a1.every((c, i) => i === 0 || c.start >= a1[i - 1].end - 0.01));
  const srt = toSrt(tl, 3); assert.match(srt, /^1\n00:00:0[3-4],\d{3} --> /); assert.equal(srtTime(3661.5), "01:01:01,500");
  assert.ok(alignCaptions({ sceneId: "x", text: "one two three four five six", audioDuration: 6, maxChars: 10 }).length >= 3);
});
test("timeline split keeps voice offset and trims", () => {
  const tl = mkTl(); splitScene(tl, "a1", 4);
  assert.equal(tl.scenes.length, 5); assert.equal(tl.scenes[1].voice.offset, 4); assert.equal(tl.scenes[1].visual.trimStart, 4);
  assert.throws(() => splitScene(tl, "a1", 0.1));
});
test("story director only targets verified elements and respects approval", async () => {
  const tl = mkTl(); assert.equal(matchElement("shows every pending approval", "x", assetsById.img1.meta.elements).id, "e1");
  const out = await directStory({ scenes: tl.scenes, assetsById, analysis });
  const d2 = out.plan.find((d) => d.sceneId === "a2");
  assert.equal(d2.camera.type, "focus"); assert.deepEqual(d2.highlights[0].elementId, "e1");
  assert.ok(out.plan.every((d) => d.highlights.every((h) => ["e1", "e2"].includes(h.elementId))));
  assert.equal(out.plan.find((d) => d.sceneId === "a1").highlights.length, 0); // no visual -> nothing invented
  applyDirection(tl, out); assert.equal(tl.scenes[1].camera.type, "none"); // not approved yet
  out.plan.forEach((d) => (d.status = "approved")); applyDirection(tl, out);
  assert.equal(tl.scenes[1].camera.type, "focus"); assert.equal(tl.scenes[1].highlights[0].source, "director");
});
test("platform adaptation re-plans instead of cropping", async () => {
  const tl = mkTl(); tl.scenes[1].camera = { type: "focus", strength: 1, focus: { x: 0.1, y: 0.2, w: 0.3, h: 0.1 } };
  const yt = await adaptTimeline({ timeline: tl, platform: "youtube", analysis });
  assert.equal(yt.width, 1920); assert.equal(yt.timeline.scenes.length, 4);
  const rl = await adaptTimeline({ timeline: tl, platform: "reels", analysis });
  assert.equal(rl.width, 1080); assert.equal(rl.height, 1920);
  assert.ok(!rl.timeline.scenes.some((s) => s.role === "technology"));
  assert.equal(rl.timeline.scenes[0].role, "hook");
  const img = rl.timeline.scenes.find((s) => s.id === "a2"); assert.equal(img.visual.fit, "cover"); assert.equal(img.camera.type, "focus");
  assert.ok(rl.timeline.subtitles.size > yt.timeline.subtitles.size && rl.timeline.subtitles.position === "safe-bottom");
  assert.ok(rl.notes.length >= 2);
  const li = await adaptTimeline({ timeline: tl, platform: "linkedin", analysis }); assert.equal(li.width, 1080);
  const cu = await adaptTimeline({ timeline: tl, platform: "custom", custom: { width: 1000, height: 600 }, analysis }); assert.equal(cu.width, 1000);
  assert.ok(shortenNarration("One two three. Four five six. Seven eight nine.", 6).split(" ").length <= 8);
});
test("walkthrough plans are validated against discovered elements and safety rules", () => {
  const inspection = { pages: [{ url: "https://x.com/", elements: [{ id: "e0", tag: "a", text: "Pricing", href: "https://x.com/pricing" }, { id: "e1", tag: "button", text: "Buy now", type: "" }, { id: "e2", tag: "input", type: "search", text: "Search" }, { id: "e3", tag: "input", type: "password", text: "pw" }] }] };
  const out = validatePlan({ workflows: [{ title: "w", steps: [{ type: "goto", url: "https://x.com/" }, { type: "goto", url: "https://evil.com/" }, { type: "click", elementId: "0:e0" }, { type: "click", elementId: "0:e1" }, { type: "click", elementId: "0:e99" }, { type: "fill", elementId: "0:e2", value: "demo" }, { type: "fill", elementId: "0:e3", value: "x" }, { type: "goto", url: "https://x.com/checkout" }] }] }, inspection, ["x.com"]);
  const types = out.workflows[0].steps.map((s) => `${s.type}:${s.elementId || s.url}`);
  assert.deepEqual(types, ["goto:https://x.com/", "click:0:e0", "fill:0:e2"]);
  assert.equal(out.dropped.length, 5);
});
