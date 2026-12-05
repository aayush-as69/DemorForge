// Pure timeline logic for the video editor: no React, no DOM, fully unit-tested (tests/timeline.test.js).
export const PPS_DEFAULT = 46;
export const RES = { "1920x1080": "16:9 · 1920×1080", "1280x720": "16:9 · 1280×720", "1080x1920": "9:16 · 1080×1920", "1080x1080": "1:1 · 1080×1080" };
export const CAMS = ["none", "zoom_in", "zoom_out", "pan_left", "pan_right", "focus"];
export const HISTORY_LIMIT = 100;
export const COALESCE_MS = 900;

export const clone = (x) => JSON.parse(JSON.stringify(x));
export const r1 = (n) => Math.round(n * 10) / 10;
export const offsetsOf = (scenes) => { let t = 0; return scenes.map((s) => { const o = t; t += s.duration; return o; }); };
export const totalOf = (tl) => (tl ? tl.scenes.reduce((n, s) => n + s.duration, 0) : 0);

/* ---------- undo / redo history ---------- */
export const newHistory = () => ({ past: [], future: [], lastKey: "", lastAt: 0 });

/** Records the state BEFORE a change. Rapid edits sharing a `key` (typing, slider drags) coalesce into one undo step. */
export function recordChange(h, before, key = "", now = Date.now()) {
  if (!(key && key === h.lastKey && now - h.lastAt < COALESCE_MS)) {
    h.past.push(clone(before));
    if (h.past.length > HISTORY_LIMIT) h.past.shift();
  }
  h.lastKey = key; h.lastAt = now; h.future = [];
}
/** Pushes an explicit snapshot (used when a drag finishes). */
export function pushSnapshot(h, snap) { h.past.push(snap); if (h.past.length > HISTORY_LIMIT) h.past.shift(); h.future = []; h.lastKey = ""; }
export function undoStep(h, cur) { if (!h.past.length) return null; h.future.push(clone(cur)); h.lastKey = ""; return h.past.pop(); }
export function redoStep(h, cur) { if (!h.future.length) return null; h.past.push(clone(cur)); h.lastKey = ""; return h.future.pop(); }

/* ---------- scene operations (mutate the draft passed in; call inside apply()) ---------- */
export function reorderScenes(n, from, to) {
  if (from === to || from < 0 || to < 0 || from >= n.scenes.length || to >= n.scenes.length) return;
  const [m] = n.scenes.splice(from, 1); n.scenes.splice(to, 0, m);
}

/** Returns an error string when the playhead can't split the scene, else null. */
export function splitError(at, duration) {
  return at > 0.5 && at < duration - 0.5 ? null : "Move the playhead inside the selected scene (≥0.5s from each end) to split";
}

export function splitScene(n, si, at, newId = Math.random().toString(36).slice(2, 12)) {
  const s = n.scenes[si];
  const words = s.narration.split(/\s+/).filter(Boolean);
  const k = Math.round((words.length * at) / s.duration);
  const b = clone(s);
  b.id = newId; b.title = `${s.title} (2)`; b.duration = r1(s.duration - at);
  b.narration = words.slice(k).join(" "); b.onScreenText = ""; b.highlights = []; b.textOverlays = [];
  b.visual.trimStart = r1((s.visual.trimStart || 0) + at);
  if (s.voice) b.voice = { ...s.voice, offset: r1((s.voice.offset || 0) + at) };
  s.duration = r1(at); s.narration = words.slice(0, k).join(" "); s.transition = "cut";
  s.highlights = (s.highlights || []).filter((h) => (h.start ?? 0) < at);
  n.scenes.splice(si + 1, 0, b);
  n.subtitles.captions = (n.subtitles.captions || []).filter((c) => c.sceneId !== s.id);
  return b.id;
}

export function setSceneVisual(n, si, asset) {
  const cur = n.scenes[si].visual;
  n.scenes[si].visual = { ...cur, assetId: asset?.id || null, type: asset ? (asset.mime.startsWith("video") ? "video" : "image") : "card", trimStart: 0 };
}

export const clampDuration = (d) => Math.min(300, Math.max(1, r1(d)));
