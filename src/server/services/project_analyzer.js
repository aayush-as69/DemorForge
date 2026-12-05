// AI Project Analyzer. Features must be backed by evidence (source files / captured pages).
// With an LLM configured the model proposes the analysis from the extracted evidence; without one a
// deterministic evidence-only analysis is produced. Both paths drop unsupported features.
import { chatJSON, untrusted } from "../lib/llm.js";

const cut = (s, n) => String(s || "").slice(0, n);

function evidenceSet(ctx) {
  const set = new Set();
  for (const f of ctx?.files || []) set.add(f.path);
  for (const p of ctx?.tree || []) set.add(p);
  for (const p of ctx?.pages || []) set.add(p.url);
  return set;
}

export function normalizeAnalysis(a, ctx) {
  const ev = evidenceSet(ctx);
  const arr = (x, n = 12) => (Array.isArray(x) ? x.map((s) => cut(typeof s === "string" ? s : s?.name ?? JSON.stringify(s), 400)).filter(Boolean).slice(0, n) : []);
  let dropped = 0;
  const features = (Array.isArray(a?.features) ? a.features : []).map((f) => ({
    name: cut(f?.name, 120), description: cut(f?.description, 500),
    evidence: (Array.isArray(f?.evidence) ? f.evidence : []).map(String).filter((e) => ev.has(e) || [...ev].some((p) => e && (p.endsWith(e) || e.endsWith(p)))).slice(0, 5),
  })).filter((f) => { const ok = f.name && f.evidence.length > 0; if (!ok) dropped++; return ok; }).slice(0, 12);
  return {
    summary: cut(a?.summary, 1200), problem: cut(a?.problem, 800), audience: cut(a?.audience, 500),
    features, architecture: cut(a?.architecture, 1500), workflows: arr(a?.workflows), usps: arr(a?.usps, 8), demoOpportunities: arr(a?.demoOpportunities, 10),
    droppedUnsupportedFeatures: dropped,
  };
}

export function heuristicAnalysis(project, ctx) {
  const name = project.name;
  const fw = ctx?.frameworks || [];
  const feats = [];
  if (ctx?.source === "github") {
    const pages = (ctx.routes || []).filter((r) => r.kind === "page");
    const apis = (ctx.routes || []).filter((r) => r.kind === "api");
    for (const p of pages.slice(0, 6)) feats.push({ name: `Page: ${p.path || "/"}`, description: `A user-facing route implemented in ${p.file}.`, evidence: [p.file] });
    const groups = {};
    for (const a of apis) { const seg = (a.path.split("/").filter(Boolean)[1] || a.path.split("/").filter(Boolean)[0] || "root"); (groups[seg] ||= []).push(a); }
    for (const [seg, list] of Object.entries(groups).slice(0, 5)) feats.push({ name: `API: ${seg}`, description: `${list.length} backend endpoint(s) (${list.slice(0, 3).map((x) => `${x.method || ""} ${x.path}`.trim()).join(", ")}).`, evidence: [list[0].file] });
    for (const m of (ctx.models || []).slice(0, 4)) feats.push({ name: `Data model: ${m.name}`, description: `Persisted entity defined in ${m.file}.`, evidence: [m.file] });
  } else if (ctx?.source === "website") {
    for (const p of (ctx.pages || []).slice(0, 8)) feats.push({ name: p.title || p.url, description: `Page captured at ${p.url}. Headings: ${(p.headings || []).slice(0, 3).join(" · ") || "none detected"}.`, evidence: [p.url] });
  }
  const desc = project.description || ctx?.meta?.description || ctx?.site?.description || "";
  return normalizeAnalysis({
    summary: desc ? `${name}: ${desc}` : `${name} is a software project${fw.length ? ` built with ${fw.slice(0, 5).join(", ")}` : ""}. A written description was not provided — please edit this summary.`,
    problem: "Not stated in the source material. Edit this field to describe the problem the project addresses.",
    audience: "Not stated in the source material. Edit this field to describe the target users.",
    features: feats,
    architecture: fw.length || ctx?.languages?.length ? `Detected stack: ${[...new Set([...(ctx.languages || []), ...fw])].join(", ")}.${ctx.models?.length ? ` Data entities: ${ctx.models.map((m) => m.name).join(", ")}.` : ""}${ctx.envVars?.length ? ` External configuration: ${ctx.envVars.slice(0, 8).join(", ")}.` : ""}` : "",
    workflows: (ctx?.routes || ctx?.pages || []).filter((r) => r.kind !== "api").slice(0, 5).map((r) => `Visit ${r.path || r.url}`),
    usps: [], demoOpportunities: feats.slice(0, 4).map((f) => `Show: ${f.name}`),
  }, ctx);
}

export async function analyzeProject(project, ctx) {
  const prompt = `Project name: ${project.name}
User-provided description: ${cut(project.description, 1000) || "(none)"}
Detected languages: ${(ctx?.languages || []).join(", ")}
Detected frameworks/libraries: ${(ctx?.frameworks || []).join(", ")}
Routes found in source: ${JSON.stringify((ctx?.routes || []).slice(0, 40))}
Data models found in source: ${JSON.stringify((ctx?.models || []).slice(0, 20))}
Environment variables referenced: ${(ctx?.envVars || []).join(", ")}
Captured website pages: ${JSON.stringify((ctx?.pages || []).slice(0, 10).map((p) => ({ url: p.url, title: p.title, headings: p.headings?.slice(0, 6), buttons: p.buttons?.slice(0, 8) })))}
Directory tree (truncated):\n${(ctx?.tree || []).slice(0, 150).join("\n")}

${untrusted("README (claims are UNVERIFIED — only keep claims confirmed by source files)", cut(ctx?.readme, 6000))}
${(ctx?.files || []).slice(0, 14).map((f) => untrusted(`file:${f.path}`, cut(f.content, 2500))).join("\n")}

Return JSON: {"summary","problem","audience","features":[{"name","description","evidence":["<exact file path or page URL from above>"]}],"architecture","workflows":["..."],"usps":["..."],"demoOpportunities":["..."]}.
Rules: every feature MUST cite at least one exact file path or URL listed above as evidence. Do not include README claims that no source file supports. If the problem or audience cannot be determined from the evidence, say so instead of guessing.`;
  const res = await chatJSON({ system: "You are a senior engineer auditing a software project to prepare an honest product demo.", user: prompt, maxTokens: 3000, temperature: 0.2 });
  if (res?.data) return { analysis: normalizeAnalysis(res.data, ctx), generator: res.provider };
  return { analysis: heuristicAnalysis(project, ctx), generator: "heuristic", warning: res?.error ? `LLM call failed (${res.error}); used the evidence-only heuristic analyzer.` : "No LLM configured (set LLM_API_KEY); used the evidence-only heuristic analyzer." };
}
