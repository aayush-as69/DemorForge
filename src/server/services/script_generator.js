// AI Script Studio: scene-by-scene demo scripts grounded in the (user-approved) analysis.
import crypto from "node:crypto";
import { chatJSON } from "../lib/llm.js";

export const FORMATS = {
  hackathon: { label: "Hackathon presentation", roles: ["hook", "problem", "solution", "demonstration", "features", "technology", "impact", "closing"] },
  walkthrough: { label: "Product walkthrough", roles: ["hook", "solution", "demonstration", "features", "closing"] },
  saas_promo: { label: "SaaS promotional video", roles: ["hook", "problem", "solution", "features", "demonstration", "impact", "closing"] },
  portfolio: { label: "Portfolio showcase", roles: ["hook", "solution", "demonstration", "technology", "impact", "closing"] },
  architecture: { label: "Technical architecture explanation", roles: ["hook", "solution", "technology", "demonstration", "closing"] },
  tutorial: { label: "Tutorial", roles: ["hook", "solution", "demonstration", "features", "closing"] },
};
export const TONES = ["professional", "friendly", "energetic", "technical", "concise"];
export const ROLE_TITLES = { hook: "Hook", problem: "The problem", solution: "Introducing the project", demonstration: "Live demonstration", features: "Key features", technology: "How it's built", impact: "Impact", closing: "Closing" };

export const WPS = 2.5; // narration words per second at normal speed
export const countWords = (t) => (String(t).trim().match(/\S+/g) || []).length;
export const estimateSeconds = (t) => Math.max(3, Math.round((countWords(t) / WPS) * 10) / 10 + 0.6);
export const sid = () => crypto.randomBytes(5).toString("hex");

const TRANSITION = { hook: "fade", problem: "fade", solution: "fade", demonstration: "cut", features: "cut", technology: "fade", impact: "fade", closing: "fade" };
const first = (s, n = 1) => (String(s || "").match(/[^.!?]+[.!?]?/g) || []).slice(0, n).join(" ").trim();
const stripPrefix = (s) => String(s || "").replace(/^[^:]*:\s*/, (m) => (m.length < 40 ? "" : m));

function sceneOf(role, narration, extra = {}) {
  return {
    id: sid(), role, title: extra.title || ROLE_TITLES[role], narration: narration.trim(),
    visual: extra.visual || "Show the most relevant captured screenshot or title card.",
    recording: extra.recording || "No recording needed — use an uploaded screenshot or a text card.",
    duration: estimateSeconds(narration), transition: TRANSITION[role] || "fade", onScreenText: extra.onScreenText ?? "",
  };
}

export function heuristicScript({ project, analysis, format = "walkthrough", tone = "professional", targetSeconds = 90 }) {
  const a = analysis || {};
  const name = project.name;
  const fmt = FORMATS[format] || FORMATS.walkthrough;
  const feats = (a.features || []).filter((f) => f.name);
  const opener = { friendly: "Meet", energetic: "Say hello to", technical: "This is", concise: "Meet", professional: "Introducing" }[tone] || "Introducing";
  const scenes = [];
  for (const role of fmt.roles) {
    if (role === "hook") scenes.push(sceneOf(role, a.problem && !/^Not stated/.test(a.problem) ? `${first(a.problem)} ${name} is here to change that.` : `${opener} ${name}. ${first(a.summary) || ""}`, { onScreenText: name, visual: "Animated title card with the project name." }));
    else if (role === "problem" && a.problem && !/^Not stated/.test(a.problem)) scenes.push(sceneOf(role, first(a.problem, 2) + (a.audience && !/^Not stated/.test(a.audience) ? ` This matters most to ${first(a.audience).replace(/\.$/, "")}.` : ""), { visual: "Text card stating the problem." }));
    else if (role === "solution") scenes.push(sceneOf(role, `${opener} ${name}. ${first(a.summary, 2).replace(new RegExp(`^${name}:\\s*`), "")}`, { onScreenText: name, visual: "Hero screenshot of the application.", recording: "Open the landing or home view." }));
    else if (role === "demonstration") {
      const wf = (a.workflows || []).slice(0, 2);
      scenes.push(sceneOf(role, wf.length ? `Let's see it in action. ${wf.map((w) => stripPrefix(w).replace(/\.$/, "")).join(". Then, ")}.` : `Let's see ${name} in action.`, { visual: "Screen recording of the main workflow.", recording: wf.length ? `Walk through: ${wf.join("; ")}` : "Record the primary user flow.", onScreenText: "Live demo" }));
    } else if (role === "features") {
      for (const f of feats.slice(0, targetSeconds > 120 ? 4 : 3)) scenes.push(sceneOf(role, `${f.name}. ${first(f.description) || ""}`, { title: f.name, visual: `Screenshot or recording of: ${f.name}.`, recording: `Show ${f.name} (evidence: ${f.evidence?.[0] || "analysis"})`, onScreenText: f.name }));
    } else if (role === "technology" && a.architecture) scenes.push(sceneOf(role, `Under the hood: ${first(a.architecture, 2)}`, { visual: "Architecture diagram or text card listing the stack.", onScreenText: "Tech stack" }));
    else if (role === "impact") scenes.push(sceneOf(role, (a.usps?.[0] ? `What sets it apart: ${a.usps[0].replace(/\.$/, "")}.` : `${name} turns the idea into something you can use today.`), { visual: "Summary text card." }));
    else if (role === "closing") scenes.push(sceneOf(role, `That's ${name}. ${project.repoUrl ? "Find the code on GitHub." : project.siteUrl ? "Try it live." : "Thanks for watching."}`, { onScreenText: project.repoUrl || project.siteUrl || name, visual: "Outro card with link." }));
  }
  return fitToTarget(scenes.filter((s) => s.narration.length > 2), targetSeconds);
}

/** Drop lowest-priority scenes until the estimated runtime fits (never drops hook/solution/closing). */
export function fitToTarget(scenes, targetSeconds) {
  const out = [...scenes];
  const prio = ["technology", "impact", "problem", "features", "demonstration"];
  const total = () => out.reduce((n, s) => n + s.duration, 0);
  for (const role of prio) {
    while (total() > targetSeconds * 1.2) {
      const idx = out.map((s, i) => [s, i]).filter(([s]) => s.role === role).map(([, i]) => i).pop();
      if (idx === undefined || out.filter((s) => s.role === role).length === 0) break;
      if ((role === "features" || role === "demonstration") && out.filter((s) => s.role === role).length <= 1) break;
      out.splice(idx, 1);
    }
  }
  return out;
}

const SCENE_SCHEMA = `{"id"?: string, "role": one of hook|problem|solution|demonstration|features|technology|impact|closing, "title", "narration", "visual": "visual instructions", "recording": "screen recording instructions", "duration": seconds (number), "transition": cut|fade, "onScreenText"}`;

export function normalizeScenes(list) {
  return (Array.isArray(list) ? list : []).slice(0, 40).map((s) => {
    const narration = String(s?.narration || "").slice(0, 1500);
    const role = Object.keys(ROLE_TITLES).includes(s?.role) ? s.role : "demonstration";
    const dur = Number(s?.duration);
    return {
      id: typeof s?.id === "string" && /^[\w-]{4,40}$/.test(s.id) ? s.id : sid(), role, title: String(s?.title || ROLE_TITLES[role]).slice(0, 120), narration,
      visual: String(s?.visual || "").slice(0, 500), recording: String(s?.recording || "").slice(0, 500),
      duration: Number.isFinite(dur) && dur > 0 ? Math.min(120, Math.max(2, dur)) : estimateSeconds(narration),
      transition: s?.transition === "cut" ? "cut" : "fade", onScreenText: String(s?.onScreenText || "").slice(0, 120),
    };
  }).filter((s) => s.narration);
}

const groundingRules = `Ground every statement in the analysis provided. Never mention features, screens or integrations that are not listed. If a detail is unknown, leave it out. Narration must be spoken-word friendly, ~${WPS} words per second.`;

export async function generateScript({ project, analysis, format, tone, targetSeconds }) {
  const fmt = FORMATS[format] || FORMATS.walkthrough;
  const res = await chatJSON({
    system: `You write product demo video scripts. Format: ${fmt.label}. Tone: ${tone}. Target total runtime: ${targetSeconds} seconds (~${Math.round(targetSeconds * WPS)} narrated words). Use the storytelling roles in this order where relevant: ${fmt.roles.join(" → ")}. ${groundingRules}`,
    user: `Project: ${project.name}\nRepo: ${project.repoUrl || "n/a"}  Site: ${project.siteUrl || "n/a"}\nApproved analysis (JSON):\n${JSON.stringify(analysis).slice(0, 9000)}\n\nReturn {"title": string, "scenes": [${SCENE_SCHEMA}]}`,
    maxTokens: 3500,
  });
  if (res?.data?.scenes) { const scenes = normalizeScenes(res.data.scenes); if (scenes.length) return { title: String(res.data.title || `${project.name} — ${fmt.label}`).slice(0, 150), scenes, generator: res.provider }; }
  return {
    title: `${project.name} — ${fmt.label}`, scenes: heuristicScript({ project, analysis, format, tone, targetSeconds }), generator: "heuristic",
    warning: res?.error ? `LLM call failed (${res.error}); used the evidence-only heuristic generator.` : "No LLM configured (set LLM_API_KEY); used the evidence-only heuristic generator.",
  };
}

export async function regenerateScene({ project, analysis, script, sceneId, instruction }) {
  const idx = script.scenes.findIndex((s) => s.id === sceneId);
  const cur = script.scenes[idx];
  const res = await chatJSON({
    system: `You rewrite ONE scene of a ${script.format} demo script. Tone: ${script.tone}. ${groundingRules}`,
    user: `Project: ${project.name}\nAnalysis: ${JSON.stringify(analysis).slice(0, 6000)}\nNeighbouring scenes: ${JSON.stringify(script.scenes.slice(Math.max(0, idx - 1), idx + 2).map((s) => ({ role: s.role, title: s.title, narration: s.narration })))}\nScene to rewrite: ${JSON.stringify(cur)}\nExtra instruction: ${instruction || "none"}\nReturn {"scene": ${SCENE_SCHEMA}}`,
    maxTokens: 800,
  });
  const n = res?.data?.scene && normalizeScenes([{ ...res.data.scene, id: cur.id }])[0];
  if (n) return { scene: n, generator: res.provider };
  // Heuristic fallback: tighten or reuse role-specific evidence
  const alt = heuristicScript({ project, analysis, format: script.format, tone: script.tone, targetSeconds: 600 }).filter((s) => s.role === cur.role);
  const pick = alt.find((s) => s.narration !== cur.narration) || cur;
  return { scene: { ...pick, id: cur.id }, generator: "heuristic", warning: "No LLM available — selected an alternative evidence-based variant for this scene." };
}
