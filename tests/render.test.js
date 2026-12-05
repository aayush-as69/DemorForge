import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makePng, makeClip, tmp } from "./helpers.js";
import { buildPlan, buildSegment, renderTimeline } from "../src/server/services/video_renderer.js";
import { synthesizeMock } from "../src/server/services/gnani_service.js";
import { probe, runFfmpeg } from "../src/server/services/media_service.js";
import { buildTimeline } from "../src/server/services/timeline_service.js";
import { adaptTimeline } from "../src/server/services/platform_adapter.js";
import { generateSubtitles } from "../src/server/services/subtitle_service.js";

const script = { scenes: [
  { id: "s1", title: "Intro hook", role: "hook", narration: "Approvals get lost in chat. Acme fixes that.", duration: 4, transition: "fade", onScreenText: "Acme" },
  { id: "s2", title: "Dashboard", role: "demonstration", narration: "The dashboard shows every pending approval with its status.", duration: 4, transition: "fade", onScreenText: "Live demo" },
  { id: "s3", title: "Recording", role: "features", narration: "Recordings of real workflows are used as footage.", duration: 3, transition: "cut" }] };

async function fixture() {
  const dir = path.dirname(tmp("x"));
  const png = await makePng(path.join(dir, "a.png")); const clip = await makeClip(path.join(dir, "c.mp4"), 3);
  const v1 = synthesizeMock({ text: script.scenes[0].narration }); const wav = path.join(dir, "v1.wav"); fs.writeFileSync(wav, v1.audio);
  const music = path.join(dir, "m.wav"); fs.writeFileSync(music, synthesizeMock({ text: "music music music music music music music music" }).audio);
  const assets = { img: { path: png, kind: "image", width: 960, height: 540 }, clip: { path: clip, kind: "video", width: 640, height: 360, hasAudio: false, duration: 3 }, v1: { path: wav, kind: "audio", duration: v1.durationSec }, music: { path: music, kind: "audio" } };
  const tl = buildTimeline({ script, project: { name: "Acme", description: "Approval tool" }, voiceByScene: { s1: { assetId: "v1", durationSec: v1.durationSec } }, visualByScene: { s2: "img", s3: "clip" }, assetsById: { img: { mime: "image/png" }, clip: { mime: "video/mp4" } }, width: 640, height: 360 });
  tl.scenes[1].camera = { type: "focus", strength: 1.2, focus: { x: 0.1, y: 0.18, w: 0.3, h: 0.22 } };
  tl.scenes[1].highlights = [{ x: 0.1, y: 0.18, w: 0.3, h: 0.22, style: "spotlight", label: "Pending", start: 0.8, duration: 2 }];
  tl.scenes[2].camera = { type: "zoom_in", strength: 1, focus: null };
  tl.audio.music = { assetId: "music", volume: 0.15, muted: false };
  tl.subtitles.highlightWords = ["approval"];
  return { tl, assets, dir };
}

test("render plan validates limits and missing assets", async () => {
  const { tl, assets } = await fixture();
  const plan = buildPlan(tl, (id) => assets[id] || null); assert.equal(plan.segs.length, 5); // intro + 3 + outro
  const broken = JSON.parse(JSON.stringify(tl)); broken.scenes[1].visual.assetId = "gone";
  assert.match(buildPlan(broken, (id) => assets[id] || null).warnings[0], /missing/);
  assert.throws(() => buildPlan({ ...tl, scenes: [] }, () => null), /no scenes/);
  assert.throws(() => buildPlan({ ...tl, width: 100 }, () => null), /resolution/);
  assert.throws(() => buildPlan(tl, (id) => assets[id] || null, { maxSeconds: 5 }), /limit/);
  const seg = buildSegment(plan.segs[2], plan, { assPath: "/tmp/x.ass", outPath: "/tmp/o.mp4" });
  assert.ok(seg.args.includes("-filter_complex") && seg.ass.includes("Dialogue:") && !seg.args.some((a) => /[;|&`$]/.test(a) && a.length < 3));
});

test("FFmpeg renders a playable MP4 with voiceover, camera, highlights, captions and music", async () => {
  const { tl, assets, dir } = await fixture();
  const out = path.join(dir, "out.mp4"); const progress = [];
  const res = await renderTimeline({ timeline: tl, resolveAsset: (id) => assets[id] || null, outPath: out, workDir: path.join(dir, "work"), onProgress: (p) => progress.push(p) });
  const info = await probe(out);
  assert.equal(info.width, 640); assert.equal(info.height, 360); assert.ok(info.hasAudio && info.hasVideo);
  const expected = tl.intro.seconds + tl.scenes.reduce((n, s) => n + s.duration, 0) + tl.outro.seconds;
  assert.ok(Math.abs(info.duration - expected) < 1.2, `${info.duration} vs ${expected}`);
  assert.ok(res.size > 10_000 && progress.length > 3 && progress.every((p, i) => i === 0 || p >= progress[i - 1] - 0.001));
  const { stdout } = await import("../src/server/services/media_service.js").then((m) => m.run(m.FFPROBE, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", out]));
  assert.equal(stdout.trim(), "h264");
});

test("vertical Instagram adaptation renders at 1080x1920 geometry (scaled-down for speed)", async () => {
  const { tl, assets, dir } = await fixture();
  tl.scenes[1].voice = null;
  const ad = await adaptTimeline({ timeline: tl, platform: "reels", analysis: {} });
  const small = ad.timeline; small.width = 360; small.height = 640;
  small.scenes.forEach((s) => { if (s.voiceStale) { s.voiceStale = false; s.voice = null; } });
  small.subtitles.captions = generateSubtitles(small, { maxChars: 22 });
  const out = path.join(dir, "reels.mp4");
  await renderTimeline({ timeline: small, resolveAsset: (id) => assets[id] || null, outPath: out, workDir: path.join(dir, "w2") });
  const info = await probe(out); assert.equal(info.width, 360); assert.equal(info.height, 640);
});

test("cancelling aborts FFmpeg and render failures surface", async () => {
  const { tl, assets, dir } = await fixture(); const ac = new AbortController();
  const p = renderTimeline({ timeline: tl, resolveAsset: (id) => assets[id] || null, outPath: path.join(dir, "c.mp4"), workDir: path.join(dir, "w3"), signal: ac.signal });
  setTimeout(() => ac.abort(), 400);
  await assert.rejects(p, (e) => e.cancelled === true || /Cancelled/.test(e.message));
  await assert.rejects(runFfmpeg(["-i", "/nonexistent/file.mp4", "/tmp/never.mp4"]), /ffmpeg exited/);
});
