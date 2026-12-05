import { test } from "node:test";
import assert from "node:assert/strict";
import { clone, offsetsOf, totalOf, newHistory, recordChange, undoStep, redoStep, pushSnapshot, reorderScenes, splitScene, splitError, setSceneVisual, clampDuration, HISTORY_LIMIT } from "../src/lib/timeline.js";

const mk = () => ({
  width: 1920, height: 1080, subtitles: { captions: [{ id: "c1", sceneId: "a", start: 0, end: 2, text: "x" }, { id: "c2", sceneId: "b", start: 0, end: 2, text: "y" }] },
  scenes: [
    { id: "a", title: "One", duration: 10, narration: "one two three four five six seven eight nine ten", onScreenText: "hi", highlights: [{ start: 1 }, { start: 8 }], textOverlays: [{}], visual: { type: "video", assetId: "v", trimStart: 2 }, voice: { assetId: "x", offset: 1 }, transition: "fade" },
    { id: "b", title: "Two", duration: 4, narration: "alpha beta", visual: { type: "card" }, transition: "fade" },
  ],
});

test("offsets and total", () => { const t = mk(); assert.deepEqual(offsetsOf(t.scenes), [0, 10]); assert.equal(totalOf(t), 14); assert.equal(totalOf(null), 0); });

test("history: undo/redo round-trip and redo is cleared by a new change", () => {
  const h = newHistory(); let cur = { v: 0 };
  for (let i = 1; i <= 3; i++) { recordChange(h, cur, ""); cur = { v: i }; }
  cur = undoStep(h, cur); assert.equal(cur.v, 2);
  cur = undoStep(h, cur); assert.equal(cur.v, 1);
  cur = redoStep(h, cur); assert.equal(cur.v, 2);
  recordChange(h, cur, ""); assert.equal(h.future.length, 0);
  assert.equal(redoStep(h, cur), null);
  assert.equal(undoStep(newHistory(), cur), null);
});

test("history: edits sharing a key within the window coalesce into one undo step", () => {
  const h = newHistory(); const t0 = 1_000_000;
  recordChange(h, { v: 0 }, "title", t0); recordChange(h, { v: 1 }, "title", t0 + 100); recordChange(h, { v: 2 }, "title", t0 + 200);
  assert.equal(h.past.length, 1);
  recordChange(h, { v: 3 }, "title", t0 + 5000); assert.equal(h.past.length, 2); // window elapsed
  recordChange(h, { v: 4 }, "other", t0 + 5100); assert.equal(h.past.length, 3);
});

test("history: capped and snapshots are deep copies", () => {
  const h = newHistory(); const o = { a: { b: 1 } };
  recordChange(h, o, ""); o.a.b = 99; assert.equal(h.past[0].a.b, 1);
  for (let i = 0; i < HISTORY_LIMIT + 20; i++) pushSnapshot(h, { i });
  assert.equal(h.past.length, HISTORY_LIMIT);
});

test("reorder moves a scene and ignores bad indexes", () => {
  const t = mk(); reorderScenes(t, 0, 1); assert.deepEqual(t.scenes.map((s) => s.id), ["b", "a"]);
  reorderScenes(t, 0, 5); reorderScenes(t, -1, 0); assert.deepEqual(t.scenes.map((s) => s.id), ["b", "a"]);
});

test("split: durations, narration, trim, voice offset, highlights and captions stay consistent", () => {
  const t = mk(); const before = totalOf(t);
  assert.equal(splitError(0.2, 10) !== null, true); assert.equal(splitError(9.8, 10) !== null, true); assert.equal(splitError(5, 10), null);
  const id = splitScene(t, 0, 4, "new1");
  assert.equal(id, "new1"); assert.equal(t.scenes.length, 3);
  const [a, b] = t.scenes;
  assert.equal(a.duration, 4); assert.equal(b.duration, 6); assert.equal(totalOf(t), before);
  assert.equal(`${a.narration} ${b.narration}`, mk().scenes[0].narration); // no words lost or duplicated
  assert.equal(b.visual.trimStart, 6); assert.equal(b.voice.offset, 5);
  assert.equal(a.transition, "cut"); assert.deepEqual(a.highlights, [{ start: 1 }]); assert.deepEqual(b.highlights, []); assert.equal(b.onScreenText, "");
  assert.deepEqual(t.subtitles.captions.map((c) => c.id), ["c2"]); // captions of the split scene are dropped for regeneration
  a.visual.trimStart = 0; assert.equal(b.visual.trimStart, 6); // independent copies
});

test("setSceneVisual chooses the visual type from the asset", () => {
  const t = mk();
  setSceneVisual(t, 1, { id: "img", mime: "image/png" }); assert.deepEqual(t.scenes[1].visual, { type: "image", assetId: "img", trimStart: 0 });
  setSceneVisual(t, 1, { id: "vid", mime: "video/mp4" }); assert.equal(t.scenes[1].visual.type, "video");
  setSceneVisual(t, 1, null); assert.equal(t.scenes[1].visual.type, "card"); assert.equal(t.scenes[1].visual.assetId, null);
});

test("clampDuration bounds resize drags", () => { assert.equal(clampDuration(-5), 1); assert.equal(clampDuration(9999), 300); assert.equal(clampDuration(2.26), 2.3); });
test("clone is deep", () => { const a = { x: { y: 1 } }; const b = clone(a); b.x.y = 2; assert.equal(a.x.y, 1); });
