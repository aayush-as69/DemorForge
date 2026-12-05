// Multi-platform adaptation. Re-plans scene selection, narration length, durations, framing, captions and
// on-screen text per platform instead of cropping the master video.
import { chatJSON } from "../lib/llm.js";
import { countWords, estimateSeconds } from "./script_generator.js";
import { generateSubtitles } from "./subtitle_service.js";
import { getTemplate } from "./templates.js";

export const PLATFORMS = {
  youtube: { label: "YouTube — Full Demo", width: 1920, height: 1080, maxSeconds: null, roles: null, intro: 3, outro: 4, captionSize: 0.043, captionPos: "bottom", maxChars: 48, pace: 1, zoom: 1 },
  linkedin: { label: "LinkedIn — Professional Showcase", width: 1080, height: 1080, maxSeconds: 90, roles: ["hook", "problem", "solution", "demonstration", "features", "impact", "closing"], intro: 1.5, outro: 2.5, captionSize: 0.05, captionPos: "bottom", maxChars: 30, pace: 0.95, zoom: 1.1 },
  reels: { label: "Instagram Reels — Vertical Showcase", width: 1080, height: 1920, maxSeconds: 45, roles: ["hook", "solution", "demonstration", "features", "closing"], intro: 0, outro: 2, captionSize: 0.052, captionPos: "safe-bottom", maxChars: 22, pace: 0.85, zoom: 1.25 },
  shorts: { label: "YouTube Shorts — Vertical", width: 1080, height: 1920, maxSeconds: 55, roles: ["hook", "solution", "demonstration", "features", "closing"], intro: 0, outro: 2, captionSize: 0.05, captionPos: "safe-bottom", maxChars: 24, pace: 0.88, zoom: 1.2 },
  square: { label: "Square social video", width: 1080, height: 1080, maxSeconds: 60, roles: ["hook", "solution", "demonstration", "features", "impact", "closing"], intro: 1.5, outro: 2, captionSize: 0.05, captionPos: "bottom", maxChars: 28, pace: 0.92, zoom: 1.1 },
  custom: { label: "Custom aspect ratio", width: 1280, height: 720, maxSeconds: null, roles: null, intro: 2, outro: 3, captionSize: 0.043, captionPos: "bottom", maxChars: 44, pace: 1, zoom: 1 },
};
const PRIORITY = ["hook", "solution", "demonstration", "features", "closing", "impact", "problem", "technology"];

export function shortenNarration(text, maxWords) {
  const sentences = String(text).match(/[^.!?]+[.!?]*/g)?.map((s) => s.trim()).filter(Boolean) || [text];
  let out = []; let n = 0;
  for (const s of sentences) { const w = countWords(s); if (n + w > maxWords && out.length) break; out.push(s); n += w; }
  let res = out.join(" ");
  if (countWords(res) > maxWords * 1.3) res = res.split(/\s+/).slice(0, Math.ceil(maxWords * 1.1)).join(" ").replace(/[,;:]$/, "") + ".";
  return res;
}
const shortText = (t, n) => (t && t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);

export async function adaptTimeline({ timeline, platform, custom, analysis }) {
  const p = { ...PLATFORMS[platform] };
  if (!PLATFORMS[platform]) throw new Error(`Unknown platform ${platform}`);
  if (platform === "custom" && custom) { p.width = Math.max(320, Math.min(2160, Math.round(custom.width / 2) * 2)); p.height = Math.max(320, Math.min(2160, Math.round(custom.height / 2) * 2)); }
  const vertical = p.height > p.width * 1.2, notes = [];
  const tl = JSON.parse(JSON.stringify(timeline));
  tl.width = p.width; tl.height = p.height; tl.aspect = platform === "custom" ? `${p.width}:${p.height}` : { youtube: "16:9", linkedin: "1:1", reels: "9:16", shorts: "9:16", square: "1:1" }[platform];
  tl.intro = { ...tl.intro, enabled: p.intro > 0, seconds: p.intro || 1 }; tl.outro = { ...tl.outro, enabled: p.outro > 0, seconds: p.outro || 1 };

  // 1. scene selection and ordering
  let scenes = tl.scenes;
  const budget = p.maxSeconds ? p.maxSeconds - (p.intro + p.outro) : null;
  if (p.roles) {
    const keep = scenes.filter((s) => p.roles.includes(s.role));
    const dropped = scenes.length - keep.length;
    if (dropped) notes.push(`Dropped ${dropped} scene(s) with roles outside this platform's story (${scenes.filter((s) => !p.roles.includes(s.role)).map((s) => s.role).join(", ")}).`);
    scenes = keep.length ? keep : scenes;
    const order = p.roles;
    const sorted = [...scenes].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
    if (sorted.some((s, i) => s !== scenes[i])) notes.push("Reordered scenes so the hook comes first, followed by the solution and demonstration.");
    scenes = sorted;
  }
  // 2. narration length
  let generator = "heuristic";
  if (budget) {
    const perScene = scenes.map((s) => Math.max(3, estimateSeconds(s.narration) * p.pace));
    let total = perScene.reduce((a, b) => a + b, 0);
    while (total > budget && scenes.length > 3) {
      const idx = [...scenes.keys()].map((i) => [i, PRIORITY.indexOf(scenes[i].role)]).sort((a, b) => b[1] - a[1])[0][0];
      notes.push(`Removed scene “${scenes[idx].title}” to fit ${p.maxSeconds}s.`);
      total -= perScene[idx]; scenes.splice(idx, 1); perScene.splice(idx, 1);
    }
    const scale = total > budget ? budget / total : 1;
    const llm = await chatJSON({
      system: `Shorten product-demo narration for ${p.label}. Keep the core message and only facts present in the original. Lead with a strong hook. Return {"scenes":[{"sceneId","narration"}]}.`,
      user: JSON.stringify({ project: analysis?.summary?.slice(0, 400), scenes: scenes.map((s, i) => ({ sceneId: s.id, role: s.role, maxWords: Math.max(6, Math.round(perScene[i] * scale * 2.5 - 2)), narration: s.narration })) }), maxTokens: 2000, temperature: 0.3,
    });
    const map = new Map((llm?.data?.scenes || []).map((x) => [x.sceneId, String(x.narration || "").trim()]));
    if (llm?.data) generator = llm.provider;
    scenes.forEach((s, i) => {
      const maxW = Math.max(6, Math.round(perScene[i] * scale * 2.5 - 2));
      const next = map.get(s.id) && countWords(map.get(s.id)) <= maxW * 1.4 ? map.get(s.id) : shortenNarration(s.narration, maxW);
      if (next !== s.narration) { s.narration = next; s.voice = null; s.voiceStale = true; }
    });
    if (scenes.some((s) => s.voiceStale)) notes.push("Narration was shortened — voiceover for changed scenes is regenerated at render time.");
  }
  // 3. durations, framing, on-screen text
  scenes.forEach((s, i) => {
    s.duration = Math.round((s.voice?.duration ? s.voice.duration - (s.voice.offset || 0) + 0.4 : estimateSeconds(s.narration) * p.pace) * 10) / 10;
    s.onScreenText = shortText(s.onScreenText, vertical ? 24 : 40);
    if (s.visual?.type !== "card") {
      if (vertical || p.width === p.height) {
        s.visual.fit = vertical ? "cover" : "contain";
        if (s.camera?.focus) s.camera = { ...s.camera, type: s.visual.type === "video" ? "none" : "focus", strength: (s.camera.strength || 1) * p.zoom };
        else if (s.visual.type === "image") s.camera = { type: i % 2 ? "pan_left" : "pan_right", strength: 1.2 * p.zoom, focus: null };
      } else if (p.zoom > 1 && s.camera?.type && s.camera.type !== "none") s.camera = { ...s.camera, strength: (s.camera.strength || 1) * p.zoom };
    }
    s.textOverlays = (s.textOverlays || []).map((o) => ({ ...o, text: shortText(o.text, vertical ? 24 : 50), size: Math.min(0.15, (o.size || 0.05) * (vertical ? 0.9 : 1)), y: vertical ? Math.max(o.y, 0.12) : o.y }));
    s.transition = p.pace < 0.9 ? "cut" : s.transition;
  });
  if (vertical) notes.push("Vertical framing: visuals fill the frame with motion across the content instead of a letterboxed crop; focus targets are kept in view.");
  tl.scenes = scenes;
  // 4. captions
  tl.subtitles = { ...tl.subtitles, size: p.captionSize, position: p.captionPos, maxChars: p.maxChars, box: vertical ? false : tl.subtitles.box };
  tl.subtitles.captions = generateSubtitles(tl, { maxChars: p.maxChars });
  notes.push(`Captions: ${Math.round(p.captionSize * 1000) / 10}% of frame height, positioned ${p.captionPos}, ≤${p.maxChars} characters per line.`);
  tl.template = tl.templateId = getTemplate(tl.templateId).id;
  return { timeline: tl, notes, generator, platform, label: p.label, width: p.width, height: p.height };
}
