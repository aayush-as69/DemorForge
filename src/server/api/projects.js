import { and, eq, desc, asc, ilike, or, sql, inArray } from "drizzle-orm";
import { db, projects, assets, scripts, drafts, jobs, activity } from "../../db/index.js";
import { r, ApiError } from "../lib/http.js";
import { v, parse } from "../lib/validate.js";
import { ownedProject } from "../lib/access.js";
import { assertPublicUrl } from "../lib/ssrf.js";
import { fetchRepoContext } from "../services/github_service.js";
import { quickInspect } from "../services/website_analyzer.js";
import { analyzeProject } from "../services/project_analyzer.js";
import { removeKey } from "../services/storage_service.js";
import { logActivity } from "./util.js";

const slim = (p) => {
  const { repoContext, ...rest } = p;
  return { ...rest, hasContext: !!repoContext, context: repoContext ? { source: repoContext.source, languages: repoContext.languages, frameworks: repoContext.frameworks, routes: repoContext.routes?.length ?? 0, models: repoContext.models?.length ?? 0, filesInspected: repoContext.files?.length ?? 0, pages: repoContext.pages?.length ?? 0, meta: repoContext.meta } : null };
};

async function counts(ids) {
  if (!ids.length) return {};
  const out = Object.fromEntries(ids.map((id) => [id, { assets: 0, scripts: 0, drafts: 0, exports: 0 }]));
  const q = async (table, key) => { const rows = await db.select({ id: table.projectId, n: sql`count(*)::int` }).from(table).where(inArray(table.projectId, ids)).groupBy(table.projectId); rows.forEach((x) => (out[x.id][key] = x.n)); };
  await Promise.all([q(assets, "assets"), q(scripts, "scripts"), q(drafts, "drafts")]);
  const ex = await db.select({ id: jobs.projectId, n: sql`count(*)::int` }).from(jobs).where(and(inArray(jobs.projectId, ids), eq(jobs.type, "render"), eq(jobs.status, "completed"))).groupBy(jobs.projectId);
  ex.forEach((x) => (out[x.id].exports = x.n));
  return out;
}

export const projectRoutes = [
  r("GET", "/dashboard", async (c) => {
    const mine = await db.select().from(projects).where(eq(projects.userId, c.user.id)).orderBy(desc(projects.updatedAt));
    const ids = mine.map((p) => p.id);
    const nm = Object.fromEntries(mine.map((p) => [p.id, p.name]));
    const js = ids.length ? await db.select().from(jobs).where(eq(jobs.userId, c.user.id)).orderBy(desc(jobs.createdAt)).limit(200) : [];
    const renders = js.filter((j) => j.type === "render");
    const dr = ids.length ? await db.select({ id: drafts.id, name: drafts.name, projectId: drafts.projectId, status: drafts.status, updatedAt: drafts.updatedAt }).from(drafts).where(inArray(drafts.projectId, ids)).orderBy(desc(drafts.updatedAt)) : [];
    const act = ids.length ? await db.select().from(activity).where(inArray(activity.projectId, ids)).orderBy(desc(activity.createdAt)).limit(8) : [];
    const cmap = await counts(ids.slice(0, 6));
    return {
      totals: { projects: mine.length, videos: renders.filter((j) => j.status === "completed").length, drafts: dr.filter((d) => d.status !== "approved").length, processing: js.filter((j) => ["queued", "running"].includes(j.status)).length },
      recentProjects: mine.slice(0, 6).map((p) => ({ ...slim(p), counts: cmap[p.id] })),
      recentExports: renders.filter((j) => j.status === "completed").slice(0, 5).map((j) => ({ id: j.id, label: j.label, projectId: j.projectId, projectName: nm[j.projectId], resultAssetId: j.resultAssetId, finishedAt: j.finishedAt })),
      draftVideos: dr.filter((d) => d.status !== "approved").slice(0, 5).map((d) => ({ ...d, projectName: nm[d.projectId] })),
      jobs: js.filter((j) => ["queued", "running"].includes(j.status)).map((j) => ({ id: j.id, type: j.type, label: j.label, status: j.status, progress: j.progress, projectName: nm[j.projectId] })),
      activity: act.map((a) => ({ ...a, projectName: nm[a.projectId] })),
    };
  }),
  r("GET", "/projects", async (c) => {
    const { q, source, sort = "updated", order = "desc" } = c.query;
    const conds = [eq(projects.userId, c.user.id)];
    if (q) conds.push(or(ilike(projects.name, `%${String(q).slice(0, 80).replace(/[%_]/g, "")}%`), ilike(projects.description, `%${String(q).slice(0, 80).replace(/[%_]/g, "")}%`)));
    if (["github", "website", "manual"].includes(source)) conds.push(eq(projects.sourceType, source));
    const col = { name: projects.name, created: projects.createdAt, updated: projects.updatedAt }[sort] || projects.updatedAt;
    const limit = Math.min(Math.max(parseInt(c.query.limit, 10) || 200, 1), 200), offset = Math.max(parseInt(c.query.offset, 10) || 0, 0);
    const [{ total }] = await db.select({ total: sql`count(*)::int` }).from(projects).where(and(...conds));
    const rows = await db.select().from(projects).where(and(...conds)).orderBy(order === "asc" ? asc(col) : desc(col), desc(projects.id)).limit(limit).offset(offset);
    const cm = await counts(rows.map((p) => p.id));
    return { projects: rows.map((p) => ({ ...slim(p), counts: cm[p.id] })), total, limit, offset };
  }),
  r("POST", "/projects", async (c) => {
    const b = parse({ name: v.str({ min: 1, max: 120 }), description: v.str({ max: 2000, optional: true }), repoUrl: v.url({ optional: true }), siteUrl: v.url({ optional: true }) }, await c.json());
    if (b.siteUrl) await assertPublicUrl(b.siteUrl);
    const [p] = await db.insert(projects).values({ userId: c.user.id, name: b.name, description: b.description || "", repoUrl: b.repoUrl, siteUrl: b.siteUrl, sourceType: "manual" }).returning();
    await logActivity(p.id, c.user.id, "project", `Created project “${p.name}”`);
    return { project: slim(p) };
  }),
  r("POST", "/projects/import/github", async (c) => {
    const b = parse({ url: v.str({ max: 300 }), name: v.str({ max: 120, optional: true }) }, await c.json());
    const ctx = await fetchRepoContext(b.url);
    const [p] = await db.insert(projects).values({ userId: c.user.id, name: b.name || ctx.meta.fullName.split("/")[1], description: ctx.meta.description || "", sourceType: "github", repoUrl: `https://github.com/${ctx.owner}/${ctx.repo}`, siteUrl: ctx.meta.homepage && /^https?:/.test(ctx.meta.homepage) ? ctx.meta.homepage : null, repoContext: ctx }).returning();
    await logActivity(p.id, c.user.id, "import", `Imported GitHub repository ${ctx.meta.fullName} (${ctx.files.length} source files inspected)`);
    return { project: slim(p) };
  }, { limit: ["import", 15, 60_000] }),
  r("POST", "/projects/import/website", async (c) => {
    const b = parse({ url: v.url(), name: v.str({ max: 120, optional: true }) }, await c.json());
    await assertPublicUrl(b.url);
    let ctx;
    try { ctx = await quickInspect(b.url); } catch (e) { throw new ApiError(e.status || 502, `Could not read the website: ${e.message}`, "site_unreachable"); }
    const host = new URL(b.url).hostname;
    const [p] = await db.insert(projects).values({ userId: c.user.id, name: b.name || ctx.site.title?.slice(0, 80) || host, description: ctx.site.description || "", sourceType: "website", siteUrl: b.url, repoContext: ctx }).returning();
    await logActivity(p.id, c.user.id, "import", `Imported live website ${host}`);
    return { project: slim(p) };
  }, { limit: ["import", 15, 60_000] }),
  r("GET", "/projects/:id", async (c) => { const p = await ownedProject(c.user, c.params.id); const cm = await counts([p.id]); return { project: { ...slim(p), counts: cm[p.id] } }; }),
  r("PUT", "/projects/:id", async (c) => {
    const p = await ownedProject(c.user, c.params.id);
    const b = parse({ name: v.str({ min: 1, max: 120, optional: true }), description: v.str({ max: 2000, optional: true }), repoUrl: v.url({ optional: true }), siteUrl: v.url({ optional: true }), templateId: v.str({ max: 40, optional: true }), branding: v.obj({ optional: true }) }, await c.json());
    if (b.siteUrl) await assertPublicUrl(b.siteUrl);
    const patch = { ...b, updatedAt: new Date() };
    if (b.branding) patch.branding = { ...p.branding, name: String(b.branding.name ?? p.branding?.name ?? "").slice(0, 80), logoAssetId: b.branding.logoAssetId || null };
    const [u] = await db.update(projects).set(patch).where(eq(projects.id, p.id)).returning();
    return { project: slim(u) };
  }),
  r("DELETE", "/projects/:id", async (c) => {
    const p = await ownedProject(c.user, c.params.id);
    const files = await db.select({ k: assets.storageKey }).from(assets).where(eq(assets.projectId, p.id));
    await db.delete(projects).where(eq(projects.id, p.id));
    await Promise.all(files.map((f) => removeKey(f.k).catch(() => {})));
    return { ok: true };
  }),
  r("GET", "/projects/:id/activity", async (c) => { const p = await ownedProject(c.user, c.params.id); return { activity: await db.select().from(activity).where(eq(activity.projectId, p.id)).orderBy(desc(activity.createdAt)).limit(50) }; }),
  r("GET", "/projects/:id/analysis", async (c) => { const p = await ownedProject(c.user, c.params.id); return { analysis: p.analysis, meta: p.analysisMeta }; }),
  r("POST", "/projects/:id/analyze", async (c) => {
    const p = await ownedProject(c.user, c.params.id);
    const { analysis, generator, warning } = await analyzeProject(p, p.repoContext || { source: p.sourceType });
    const meta = { generator, warning, generatedAt: new Date().toISOString(), approvedAt: null };
    await db.update(projects).set({ analysis, analysisMeta: meta, updatedAt: new Date() }).where(eq(projects.id, p.id));
    await logActivity(p.id, c.user.id, "analysis", `Generated project analysis (${generator})`);
    return { analysis, meta };
  }, { limit: ["ai", 20, 60_000] }),
  r("PUT", "/projects/:id/analysis", async (c) => {
    const p = await ownedProject(c.user, c.params.id);
    const b = parse({ analysis: v.obj(), approve: v.bool({ optional: true }) }, await c.json());
    const a = b.analysis; const s = (x, n) => String(x ?? "").slice(0, n); const arr = (x, n = 15) => (Array.isArray(x) ? x.map((i) => s(i, 400)).filter(Boolean).slice(0, n) : []);
    const clean = {
      summary: s(a.summary, 1500), problem: s(a.problem, 1000), audience: s(a.audience, 600), architecture: s(a.architecture, 2000), workflows: arr(a.workflows), usps: arr(a.usps, 10), demoOpportunities: arr(a.demoOpportunities, 12),
      features: (Array.isArray(a.features) ? a.features : []).slice(0, 20).map((f) => ({ name: s(f.name, 120), description: s(f.description, 600), evidence: arr(f.evidence, 5) })).filter((f) => f.name),
    };
    const meta = { ...(p.analysisMeta || {}), editedAt: new Date().toISOString(), approvedAt: b.approve ? new Date().toISOString() : null };
    await db.update(projects).set({ analysis: clean, analysisMeta: meta, updatedAt: new Date() }).where(eq(projects.id, p.id));
    if (b.approve) await logActivity(p.id, c.user.id, "analysis", "Approved project analysis");
    return { analysis: clean, meta };
  }),
];
