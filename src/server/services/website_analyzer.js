// Website analysis and AI walkthrough planning. Plans are validated against what was actually found on the site.
import { safeFetch, hostAllowed } from "../lib/ssrf.js";
import { chatJSON, untrusted } from "../lib/llm.js";
import { DANGER, DANGER_HREF } from "./browser_agent.js";

const strip = (s) => String(s).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** Light, browserless inspection used when importing a live URL (no JS execution). */
export async function quickInspect(url) {
  const res = await safeFetch(url, { timeoutMs: 15000, maxBytes: 1_500_000 });
  if (!res.ok) throw Object.assign(new Error(`The site responded with HTTP ${res.status}`), { status: 502 });
  const html = res.body;
  const title = strip((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  const description = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) || html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i) || [])[1] || "";
  const headings = [...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)].map((m) => strip(m[1])).filter(Boolean).slice(0, 15);
  const buttons = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/gi)].map((m) => strip(m[1])).filter((t) => t && t.length < 50).slice(0, 15);
  const links = []; const seen = new Set();
  for (const m of html.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try { const u = new URL(m[1], res.url); if (!hostAllowed(u.toString(), [new URL(res.url).hostname]) || seen.has(u.pathname)) continue; seen.add(u.pathname); links.push({ url: u.toString(), text: strip(m[2]).slice(0, 50) }); } catch { /* ignore */ }
    if (links.length >= 30) break;
  }
  return { source: "website", url: res.url, site: { title, description }, meta: { description }, pages: [{ url: res.url, title, headings, buttons }], links };
}

/* ---- plan validation: the model/heuristic can only reference things that were really discovered ---- */
export function validatePlan(plan, inspection, allowedHosts) {
  const pageByUrl = new Map((inspection.pages || []).map((p) => [p.url.replace(/\/$/, ""), p]));
  const idOk = (id) => { const [pi, eid] = String(id).split(":"); const p = inspection.pages?.[Number(pi)]; return p?.elements?.find((e) => e.id === eid); };
  const dropped = []; const workflows = [];
  for (const [wi, w] of (plan?.workflows || []).slice(0, 8).entries()) {
    const steps = [];
    for (const s of (w.steps || []).slice(0, 14)) {
      const type = s?.type;
      if (type === "goto") { if (typeof s.url === "string" && hostAllowed(s.url, allowedHosts) && !DANGER_HREF.test(s.url)) steps.push({ type, url: s.url, label: String(s.label || "Open page").slice(0, 80) }); else dropped.push(`goto ${s?.url}`); }
      else if (type === "scroll") steps.push({ type, amount: Math.min(1, Math.max(0.2, Number(s.amount) || 0.6)), label: String(s.label || "Scroll").slice(0, 80) });
      else if (type === "wait") steps.push({ type, ms: Math.min(3000, Number(s.ms) || 1000), label: "Pause" });
      else if (type === "screenshot") steps.push({ type, label: String(s.label || "Screenshot").slice(0, 80) });
      else if (["click", "highlight", "fill"].includes(type)) {
        const el = idOk(s.elementId);
        if (!el) { dropped.push(`${type} unknown element ${s.elementId}`); continue; }
        if (type !== "highlight" && (DANGER.test(el.text) || DANGER_HREF.test(el.href || "") || el.type === "submit" || el.type === "password")) { dropped.push(`${type} unsafe element “${el.text}”`); continue; }
        if (type === "fill" && !(el.type === "search" || el.type === "text")) { dropped.push(`fill non-search field “${el.text}”`); continue; }
        steps.push({ type, elementId: s.elementId, value: type === "fill" ? String(s.value || "").slice(0, 80) : undefined, label: String(s.label || `${type} “${el.text}”`).slice(0, 80) });
      }
    }
    if (steps.length) workflows.push({ id: `wf${wi}`, title: String(w.title || `Workflow ${wi + 1}`).slice(0, 100), goal: String(w.goal || "").slice(0, 200), sceneHint: String(w.sceneHint || "demonstration").slice(0, 40), steps });
  }
  return { summary: String(plan?.summary || "").slice(0, 600), workflows, dropped };
}

export function heuristicPlan(inspection, allowedHosts) {
  const pages = inspection.pages || [];
  const workflows = [];
  const start = pages[0];
  if (start) workflows.push({ title: "Landing page overview", goal: "Introduce the product's first impression", sceneHint: "solution", steps: [{ type: "goto", url: start.url, label: "Open home page" }, { type: "wait", ms: 1200 }, { type: "screenshot", label: "Home page" }, { type: "scroll", amount: 0.7, label: "Scroll through the page" }, { type: "screenshot", label: "Below the fold" }] });
  pages.slice(1, 5).forEach((p, i) => {
    const navEl = start?.elements.find((e) => e.href && e.href.replace(/\/$/, "").split("#")[0] === p.url.replace(/\/$/, "") && e.inNav);
    const h1 = p.elements.find((e) => e.tag === "h1" || e.tag === "h2");
    workflows.push({ title: `Explore: ${p.title || new URL(p.url).pathname}`, goal: `Show the ${new URL(p.url).pathname} page`, sceneHint: "features", steps: [
      navEl ? { type: "goto", url: start.url, label: "Start from home" } : { type: "goto", url: p.url, label: `Open ${new URL(p.url).pathname}` },
      ...(navEl ? [{ type: "click", elementId: `0:${navEl.id}`, label: `Click “${navEl.text}” in the menu` }] : []),
      { type: "wait", ms: 1000 }, ...(h1 && pages.indexOf(p) >= 0 ? [{ type: "highlight", elementId: `${pages.indexOf(p)}:${h1.id}`, label: `Highlight “${h1.text}”` }] : []),
      { type: "screenshot", label: p.title || p.url }, { type: "scroll", amount: 0.6, label: "Scroll" }, { type: "screenshot", label: `${p.title || "Page"} (scrolled)` }] });
  });
  return { summary: `Heuristic plan covering ${workflows.length} workflow(s) found by inspecting ${pages.length} page(s).`, workflows };
}

export async function proposePlan({ inspection, project, allowedHosts, hasCredentials }) {
  const brief = (inspection.pages || []).map((p, pi) => ({ pageIndex: pi, url: p.url, title: p.title, headings: p.headings.slice(0, 6), elements: p.elements.slice(0, 25).map((e) => ({ elementId: `${pi}:${e.id}`, tag: e.tag, type: e.type, text: e.text, href: e.href || undefined })) }));
  const res = await chatJSON({
    system: `You plan a safe, read-only product walkthrough of a live website for a demo video. Use ONLY elementIds and URLs from the inspection data. Allowed step types: goto{url}, click{elementId}, highlight{elementId}, scroll{amount 0-1}, wait{ms}, screenshot{label}, fill{elementId,value} (search boxes only). Never purchase, pay, delete, log out, subscribe or submit forms. ${hasCredentials ? "A test account is available; pages behind login may be shown." : "No credentials: only public pages."} 2-6 workflows, each starting with a goto.`,
    user: `Project: ${project.name}\n${project.description || ""}\n${untrusted("website inspection", JSON.stringify(brief).slice(0, 14000))}\nReturn {"summary","workflows":[{"title","goal","sceneHint":"hook|solution|demonstration|features|technology|impact","steps":[...]}]}`,
    maxTokens: 3000, temperature: 0.3,
  });
  let generator = "heuristic", warning;
  let plan = null;
  if (res?.data?.workflows) { plan = validatePlan(res.data, inspection, allowedHosts); generator = res.provider; }
  if (!plan || !plan.workflows.length) {
    plan = validatePlan(heuristicPlan(inspection, allowedHosts), inspection, allowedHosts); generator = "heuristic";
    warning = res?.error ? `LLM call failed (${res.error}); used the heuristic planner.` : !res ? "No LLM configured; used the heuristic planner." : "The LLM plan contained no valid steps; used the heuristic planner.";
  }
  return { plan, generator, warning };
}
