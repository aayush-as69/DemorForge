// Subtitle Studio. Captions are *aligned* to narration: the narration text is split into readable
// chunks and timed proportionally across the measured duration of the generated voiceover for that scene.
// (No ASR is run — timings are estimates derived from real audio duration, and are fully editable.)
import crypto from "node:crypto";

const cid = () => crypto.randomBytes(4).toString("hex");

export function chunkText(text, maxChars = 42) {
  const words = String(text).replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const chunks = []; let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > maxChars) { chunks.push(cur); cur = w; }
    else cur = cur ? cur + " " + w : w;
    if (/[.!?;:]$/.test(w) && cur.length > maxChars * 0.5) { chunks.push(cur); cur = ""; }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

/** Returns scene-relative captions [{id, sceneId, start, end, text}] */
export function alignCaptions({ sceneId, text, audioDuration, maxChars = 42, lead = 0.1 }) {
  const chunks = chunkText(text, maxChars);
  if (!chunks.length) return [];
  const total = Math.max(0.5, audioDuration - lead - 0.1);
  const weight = chunks.map((c) => c.length + 4);
  const sum = weight.reduce((a, b) => a + b, 0);
  let t = lead;
  return chunks.map((c, i) => {
    const d = (weight[i] / sum) * total;
    const cap = { id: cid(), sceneId, start: round(t), end: round(t + d), text: c };
    t += d;
    return cap;
  });
}
const round = (n) => Math.round(n * 100) / 100;

export function sceneOffsets(scenes) {
  let t = 0;
  return scenes.map((s) => { const o = t; t += s.duration; return o; });
}

export function generateSubtitles(timeline, { maxChars = 42 } = {}) {
  const out = [];
  for (const s of timeline.scenes) {
    if (!s.narration) continue;
    const audioDur = s.voice?.assetId && s.voice.duration ? Math.min(s.voice.duration - (s.voice.offset || 0), s.duration) : s.duration;
    out.push(...alignCaptions({ sceneId: s.id, text: s.narration, audioDuration: audioDur, maxChars }).map((c) => ({ ...c, end: Math.min(c.end, s.duration) })));
  }
  return out;
}

const pad = (n, l = 2) => String(Math.floor(n)).padStart(l, "0");
export function srtTime(sec) {
  const ms = Math.round(sec * 1000);
  return `${pad(ms / 3600000)}:${pad((ms % 3600000) / 60000)}:${pad((ms % 60000) / 1000)},${pad(ms % 1000, 3)}`;
}

/** Absolute-time SRT from timeline captions (honours intro offset). */
export function toSrt(timeline, introSeconds = 0) {
  const offsets = sceneOffsets(timeline.scenes);
  const idx = new Map(timeline.scenes.map((s, i) => [s.id, i]));
  const rows = [];
  for (const c of timeline.subtitles?.captions || []) {
    const i = idx.get(c.sceneId); if (i === undefined) continue;
    rows.push({ start: introSeconds + offsets[i] + c.start, end: introSeconds + offsets[i] + c.end, text: c.text });
  }
  rows.sort((a, b) => a.start - b.start);
  return rows.map((r, i) => `${i + 1}\n${srtTime(r.start)} --> ${srtTime(r.end)}\n${r.text}\n`).join("\n");
}
