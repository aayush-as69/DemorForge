// AI-Directed Storytelling. Produces an *editable* direction plan (camera, highlights, titles, callouts)
// per scene. Targets are limited to VERIFIED interface elements captured from real pages (asset.meta.elements);
// nothing is invented. The user approves or edits every treatment before it is applied to the timeline.
import { chatJSON } from "../lib/llm.js";

export const STORY_ARC = ["hook", "problem", "solution", "demonstration", "features", "technology", "impact", "closing"];
const CAMERA_BY_ROLE = { hook: "zoom_in", problem: "zoom_in", solution: "zoom_out", demonstration: "pan_right", features: "zoom_in", technology: "pan_left", impact: "zoom_out", closing: "zoom_out" };
export const CAMERA_TYPES = ["none", "zoom_in", "zoom_out", "pan_left", "pan_right", "focus"];

const STOP = new Set("the a an and or of to in on for with is are was be as at by it this that from your you our we can will into then their its".split(" "));
const tokens = (s) => String(s || "").toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((w) => !STOP.has(w)) || [];

export function matchElement(narration, title, elements) {
  const nt = new Set(tokens(`${narration} ${title}`));
  let best = null, bestScore = 0;
  for (const el of elements) {
    const et = tokens(el.text || el.label || "");
    if (!et.length || !el.box) continue;
    const score = et.filter((w) => nt.has(w)).length / et.length * Math.min(1, et.length);
    if (score > bestScore) { best = el; bestScore = score; }
  }
  return bestScore >= 0.5 ? best : null;
}

const validBox = (b) => b && [b.x, b.y, b.w, b.h].every((n) => typeof n === "number" && n >= 0 && n <= 1) && b.w > 0.01 && b.h > 0.01;

export function heuristicDirection({ scenes, assetsById, analysis }) {
  const stack = (analysis?.architecture?.match(/Detected stack: ([^.]+)\./)?.[1] || "").trim();
  let prevRole = null, panFlip = false;
  return scenes.map((sc, idx) => {
    const asset = sc.visual?.assetId ? assetsById[sc.visual.assetId] : null;
    const elements = (asset?.meta?.elements || []).filter((e) => validBox(e.box));
    const role = sc.role || (idx === 0 ? "hook" : idx === scenes.length - 1 ? "closing" : "demonstration");
    const d = {
      sceneId: sc.id, role, camera: { type: "none", strength: 1, focus: null }, highlights: [], overlays: [], transition: sc.transition || "fade",
      rationale: "", status: "proposed", verified: true,
    };
    if (!asset) {
      // text card: add a section intro or a stack flow built from detected technologies
      if (role === "technology" && stack) d.overlays.push({ text: stack.split(/,\s*/).slice(0, 5).join("  →  "), x: 0.5, y: 0.7, start: 0.6, duration: Math.max(1, sc.duration - 1), size: 0.045, kind: "callout" });
      d.rationale = "No visual attached to this scene — kept as a clean title card" + (d.overlays.length ? " with a flow of the technologies detected in the repository." : ".");
    } else {
      const el = elements.length ? matchElement(sc.narration, sc.title, elements) : null;
      if (el) {
        d.camera = { type: asset.mime?.startsWith("video") ? "none" : "focus", strength: 1.2, focus: el.box };
        d.highlights.push({ ...el.box, style: ["features", "demonstration"].includes(role) ? "outline" : "spotlight", label: String(el.text).slice(0, 40), start: 0.8, duration: Math.max(1.5, sc.duration - 1.4), elementId: el.id });
        d.rationale = `Narration mentions “${String(el.text).slice(0, 40)}”, which is a real element captured on this page — focus the camera and outline it.`;
      } else if (!asset.mime?.startsWith("video")) {
        const t = CAMERA_BY_ROLE[role] || "zoom_in";
        if (t.startsWith("pan")) { panFlip = !panFlip; d.camera = { type: panFlip ? "pan_right" : "pan_left", strength: 1, focus: null }; } else d.camera = { type: t, strength: 0.8, focus: null };
        d.rationale = "No captured element matches this narration, so only a subtle camera move is used (no highlight is invented).";
      } else d.rationale = "Screen recording — keep native motion; no camera effect added.";
      if (role !== prevRole && sc.role && idx > 0 && ["demonstration", "features", "technology"].includes(role)) d.overlays.push({ text: sc.title, x: 0.5, y: 0.1, start: 0.3, duration: Math.min(2.2, sc.duration - 0.5), size: 0.05, kind: "callout" });
    }
    prevRole = role;
    return d;
  });
}

export async function directStory({ scenes, assetsById, analysis, audience = "", style = "professional" }) {
  const base = heuristicDirection({ scenes, assetsById, analysis });
  const verified = {};
  for (const sc of scenes) { const a = sc.visual?.assetId && assetsById[sc.visual.assetId]; if (a) verified[sc.id] = (a.meta?.elements || []).filter((e) => validBox(e.box)).map((e) => ({ id: e.id, text: String(e.text).slice(0, 60) })); }
  const res = await chatJSON({
    system: `You are a video director for product demos. Style: ${style}. Audience: ${audience || "general"}. Pick camera moves and highlight targets for each scene. You may ONLY target element ids listed in verifiedElements for that scene. Keep effects restrained (max one camera move and one highlight per scene). Camera types: ${CAMERA_TYPES.join(", ")}.`,
    user: JSON.stringify({ scenes: scenes.map((s) => ({ sceneId: s.id, role: s.role, title: s.title, narration: s.narration, hasVisual: !!s.visual?.assetId, verifiedElements: verified[s.id] || [] })) }) + `\nReturn {"scenes":[{"sceneId","camera":"<type>","highlightElementId":"<id or null>","highlightStyle":"outline|spotlight","calloutText":"<short text or empty>","rationale"}]}`,
    maxTokens: 2500, temperature: 0.3,
  });
  let generator = "heuristic"; let warning = res?.error ? `LLM call failed (${res.error}); used the evidence-only heuristic director.` : !res ? "No LLM configured; used the evidence-only heuristic director." : undefined;
  if (res?.data?.scenes) {
    generator = res.provider;
    for (const pick of res.data.scenes) {
      const d = base.find((b) => b.sceneId === pick.sceneId); if (!d) continue;
      const sc = scenes.find((s) => s.id === d.sceneId); const asset = sc.visual?.assetId && assetsById[sc.visual.assetId];
      if (!asset) continue;
      const el = pick.highlightElementId && (asset.meta?.elements || []).find((e) => e.id === pick.highlightElementId && validBox(e.box));
      const type = CAMERA_TYPES.includes(pick.camera) ? pick.camera : d.camera.type;
      if (asset.mime?.startsWith("image") || type === "none") d.camera = { type: el && type === "none" ? "focus" : type, strength: 1, focus: el && type !== "none" ? el.box : null };
      d.highlights = el ? [{ ...el.box, style: pick.highlightStyle === "spotlight" ? "spotlight" : "outline", label: String(el.text).slice(0, 40), start: 0.8, duration: Math.max(1.5, sc.duration - 1.4), elementId: el.id }] : [];
      if (typeof pick.calloutText === "string" && pick.calloutText.trim()) d.overlays = [{ text: pick.calloutText.trim().slice(0, 60), x: 0.5, y: 0.1, start: 0.4, duration: Math.min(2.4, sc.duration - 0.5), size: 0.05, kind: "callout" }];
      if (typeof pick.rationale === "string") d.rationale = pick.rationale.slice(0, 300);
    }
  }
  return { plan: base, generator, warning };
}

/** Apply approved direction items to timeline scenes. Director overlays are replaced, manual ones kept. */
export function applyDirection(timeline, direction) {
  const byId = new Map((direction?.plan || []).map((d) => [d.sceneId, d]));
  for (const s of timeline.scenes) {
    const d = byId.get(s.id); if (!d) continue;
    s.textOverlays = (s.textOverlays || []).filter((o) => o.source !== "director");
    s.highlights = (s.highlights || []).filter((h) => h.source !== "director");
    if (d.status !== "approved") continue;
    s.camera = { ...d.camera };
    s.highlights.push(...d.highlights.map((h) => ({ ...h, source: "director" })));
    s.textOverlays.push(...d.overlays.map((o) => ({ ...o, source: "director" })));
    if (d.transition) s.transition = d.transition;
  }
  return timeline;
}
