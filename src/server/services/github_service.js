// GitHub import: metadata, README, directory tree, relevant source files and *evidence extraction*.
// Repository contents are treated as untrusted data and are never executed.
import { ApiError } from "../lib/errors.js";
import { config } from "../lib/config.js";

export function parseRepoUrl(input) {
  let u;
  try { u = new URL(String(input).trim()); } catch { throw new ApiError(400, "Enter a valid GitHub repository URL", "invalid_url"); }
  if (u.protocol !== "https:" || !["github.com", "www.github.com"].includes(u.hostname)) throw new ApiError(400, "Only https://github.com/<owner>/<repo> URLs are supported", "invalid_url");
  const [owner, repoRaw] = u.pathname.split("/").filter(Boolean);
  const repo = (repoRaw || "").replace(/\.git$/, "");
  if (!owner || !repo || !/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) throw new ApiError(400, "URL must look like https://github.com/<owner>/<repo>", "invalid_url");
  return { owner, repo };
}

const SKIP = /(^|\/)(node_modules|dist|build|\.next|\.git|vendor|venv|__pycache__|coverage|\.venv|target)\//;
const BINARY = /\.(png|jpe?g|gif|webp|ico|svg|mp4|mov|webm|mp3|wav|woff2?|ttf|eot|pdf|zip|gz|lock|map|min\.js)$/i;
const MANIFESTS = /(^|\/)(package\.json|requirements\.txt|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|build\.gradle|composer\.json|Gemfile|Dockerfile|docker-compose\.ya?ml|vercel\.json|netlify\.toml|\.env\.example|schema\.prisma)$/;

export function scoreFile(path) {
  if (SKIP.test(path) || BINARY.test(path)) return -1;
  const depth = path.split("/").length;
  let s = 0;
  if (MANIFESTS.test(path)) s += depth <= 2 ? 100 : 40;
  if (/(^|\/)(app|pages)\/.*(page|route|layout)\.(t|j)sx?$/.test(path) || /(^|\/)pages\/[^/]+\.(t|j)sx?$/.test(path)) s += 70;
  if (/(^|\/)(routes?|controllers?|views|api|routers?|endpoints)\//.test(path)) s += 60;
  if (/(^|\/)(main|app|server|index|__main__|manage|wsgi|asgi)\.(py|js|ts|jsx|tsx|go|rs|java|rb|php)$/.test(path)) s += 55;
  if (/(^|\/)(models?|schema|db|database)[./]/.test(path)) s += 50;
  if (/(App|router|routes)\.(t|j)sx?$/.test(path)) s += 50;
  if (/\.(py|js|jsx|ts|tsx|go|rs|java|rb|php|vue|svelte)$/.test(path)) s += 10;
  if (/(test|spec|__tests__|\.d\.ts)/.test(path)) s -= 40;
  s -= depth * 2;
  return s;
}

async function gh(path, { token, fetchImpl }) {
  const headers = { accept: "application/vnd.github+json", "user-agent": "DemoForge", "x-github-api-version": "2022-11-28" };
  if (token) headers.authorization = `Bearer ${token}`; // sent only to api.github.com
  const res = await fetchImpl(`https://api.github.com${path}`, { headers, signal: AbortSignal.timeout(20000) });
  if (res.status === 404) throw new ApiError(404, "Repository not found (or private without a GITHUB_TOKEN)", "repo_not_found");
  if (res.status === 403 || res.status === 429) throw new ApiError(429, "GitHub API rate limit reached. Configure GITHUB_TOKEN on the server.", "github_rate_limited");
  if (!res.ok) throw new ApiError(502, `GitHub API error ${res.status}`, "github_error");
  return res.json();
}
const b64 = (s) => Buffer.from(String(s || "").replace(/\n/g, ""), "base64").toString("utf8");

export async function fetchRepoContext(url, { fetchImpl = fetch, token = config.githubToken, maxFiles = 28, maxFileBytes = 30_000 } = {}) {
  const { owner, repo } = parseRepoUrl(url);
  const opts = { token, fetchImpl };
  const meta = await gh(`/repos/${owner}/${repo}`, opts);
  const [readme, treeRes] = await Promise.all([
    gh(`/repos/${owner}/${repo}/readme`, opts).then((r) => b64(r.content)).catch(() => ""),
    gh(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(meta.default_branch)}?recursive=1`, opts).catch(() => ({ tree: [], truncated: false })),
  ]);
  const tree = (treeRes.tree || []).filter((t) => t.type === "blob").map((t) => ({ path: t.path, size: t.size || 0 }));
  const ranked = tree.map((t) => ({ ...t, score: scoreFile(t.path) })).filter((t) => t.score > 0 && t.size < 400_000).sort((a, b) => b.score - a.score).slice(0, maxFiles);
  const files = [];
  for (const f of ranked) {
    try {
      const c = await gh(`/repos/${owner}/${repo}/contents/${f.path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(meta.default_branch)}`, opts);
      if (c.encoding === "base64") files.push({ path: f.path, size: f.size, content: b64(c.content).slice(0, maxFileBytes) });
    } catch (e) { if (e.code === "github_rate_limited") break; }
  }
  const evidence = extractEvidence({ tree, files, readme });
  return {
    source: "github", owner, repo,
    meta: { fullName: meta.full_name, description: meta.description, homepage: meta.homepage, stars: meta.stargazers_count, language: meta.language, topics: meta.topics || [], defaultBranch: meta.default_branch, pushedAt: meta.pushed_at, license: meta.license?.spdx_id },
    readme: readme.slice(0, 12_000),
    tree: tree.map((t) => t.path).slice(0, 600), treeTruncated: !!treeRes.truncated || tree.length > 600,
    files: files.map((f) => ({ path: f.path, size: f.size, content: f.content.slice(0, 6000) })),
    ...evidence,
  };
}

const FRAMEWORKS = {
  next: "Next.js", react: "React", vue: "Vue", svelte: "Svelte", "@angular/core": "Angular", vite: "Vite", express: "Express", fastify: "Fastify", "@nestjs/core": "NestJS", koa: "Koa",
  tailwindcss: "Tailwind CSS", prisma: "Prisma", "@prisma/client": "Prisma", "drizzle-orm": "Drizzle ORM", mongoose: "MongoDB (Mongoose)", sequelize: "Sequelize", typeorm: "TypeORM", pg: "PostgreSQL", mysql2: "MySQL",
  playwright: "Playwright", puppeteer: "Puppeteer", openai: "OpenAI SDK", "@anthropic-ai/sdk": "Anthropic SDK", langchain: "LangChain", stripe: "Stripe", "socket.io": "Socket.IO", graphql: "GraphQL", "next-auth": "NextAuth", "@supabase/supabase-js": "Supabase", firebase: "Firebase", redux: "Redux", zustand: "Zustand",
  fastapi: "FastAPI", flask: "Flask", django: "Django", sqlalchemy: "SQLAlchemy", alembic: "Alembic", pydantic: "Pydantic", celery: "Celery", torch: "PyTorch", tensorflow: "TensorFlow", pandas: "pandas", streamlit: "Streamlit", gradio: "Gradio", uvicorn: "Uvicorn", "scikit-learn": "scikit-learn", transformers: "Hugging Face Transformers",
};

export function extractEvidence({ tree = [], files = [], readme = "" }) {
  const frameworks = new Set(); const dependencies = new Set(); const routes = []; const models = []; const envVars = new Set(); const scripts = {};
  const byExt = {};
  for (const t of tree) { const e = (t.path.match(/\.([a-z0-9]+)$/i) || [])[1]; if (e) byExt[e.toLowerCase()] = (byExt[e.toLowerCase()] || 0) + 1; }
  const LANG = { js: "JavaScript", jsx: "JavaScript", ts: "TypeScript", tsx: "TypeScript", py: "Python", go: "Go", rs: "Rust", java: "Java", rb: "Ruby", php: "PHP", vue: "Vue", svelte: "Svelte", cs: "C#", kt: "Kotlin", swift: "Swift" };
  const langs = {}; for (const [e, n] of Object.entries(byExt)) if (LANG[e]) langs[LANG[e]] = (langs[LANG[e]] || 0) + n;
  const languages = Object.entries(langs).sort((a, b) => b[1] - a[1]).map(([l]) => l).slice(0, 5);

  // Routes inferred from file layout (Next.js app/pages routers)
  for (const t of tree) {
    const p = t.path;
    let m;
    if ((m = p.match(/(?:^|\/)app\/(.*?)\/?page\.(?:t|j)sx?$/))) routes.push({ kind: "page", path: "/" + m[1].replace(/\([^)]*\)\/?/g, "").replace(/\/$/, ""), file: p });
    else if ((m = p.match(/(?:^|\/)app\/(.*?)\/route\.(?:t|j)s$/))) routes.push({ kind: "api", path: "/" + m[1], file: p });
    else if ((m = p.match(/(?:^|\/)pages\/api\/(.*?)\.(?:t|j)sx?$/))) routes.push({ kind: "api", path: "/api/" + m[1].replace(/\/index$/, ""), file: p });
    else if ((m = p.match(/(?:^|\/)pages\/(?!api\/|_)(.*?)\.(?:t|j)sx?$/))) routes.push({ kind: "page", path: "/" + m[1].replace(/index$/, "").replace(/\/$/, ""), file: p });
  }
  for (const f of files) {
    const c = f.content;
    if (/(^|\/)package\.json$/.test(f.path)) {
      try {
        const pj = JSON.parse(c);
        for (const d of Object.keys({ ...pj.dependencies, ...pj.devDependencies })) { dependencies.add(d); if (FRAMEWORKS[d]) frameworks.add(FRAMEWORKS[d]); }
        Object.assign(scripts, pj.scripts || {});
      } catch { /* truncated JSON: scan by regex */ for (const m of c.matchAll(/"([@\w./-]+)"\s*:\s*"[\^~\d]/g)) { dependencies.add(m[1]); if (FRAMEWORKS[m[1]]) frameworks.add(FRAMEWORKS[m[1]]); } }
    }
    if (/requirements.*\.txt$|pyproject\.toml$/.test(f.path)) for (const m of c.matchAll(/^\s*"?([A-Za-z][\w.-]+)/gm)) { const d = m[1].toLowerCase(); dependencies.add(d); if (FRAMEWORKS[d]) frameworks.add(FRAMEWORKS[d]); }
    if (/(^|\/)Dockerfile$|docker-compose/.test(f.path)) frameworks.add("Docker");
    if (/\.(py)$/.test(f.path)) {
      for (const m of c.matchAll(/@(?:\w+)\.(get|post|put|patch|delete)\(\s*["']([^"']+)["']/g)) routes.push({ kind: "api", method: m[1].toUpperCase(), path: m[2], file: f.path });
      for (const m of c.matchAll(/@\w+\.route\(\s*["']([^"']+)["']/g)) routes.push({ kind: "api", path: m[1], file: f.path });
      for (const m of c.matchAll(/^class\s+(\w+)\((?:\w+\.)?(?:Base|Model|db\.Model|DeclarativeBase|SQLModel)[^)]*\)/gm)) models.push({ name: m[1], file: f.path });
      for (const m of c.matchAll(/os\.(?:getenv|environ\.get)\(\s*["'](\w+)/g)) envVars.add(m[1]);
    }
    if (/\.(js|jsx|ts|tsx|mjs)$/.test(f.path)) {
      for (const m of c.matchAll(/\b(?:app|router|server)\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/g)) routes.push({ kind: "api", method: m[1].toUpperCase(), path: m[2], file: f.path });
      for (const m of c.matchAll(/<Route[^>]*\spath=["']([^"']+)["']/g)) routes.push({ kind: "page", path: m[1], file: f.path });
      for (const m of c.matchAll(/pgTable\(\s*["'](\w+)["']/g)) models.push({ name: m[1], file: f.path });
      for (const m of c.matchAll(/mongoose\.model\(\s*["'](\w+)["']/g)) models.push({ name: m[1], file: f.path });
      for (const m of c.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) envVars.add(m[1]);
    }
    if (/schema\.prisma$/.test(f.path)) for (const m of c.matchAll(/^model\s+(\w+)\s*\{/gm)) models.push({ name: m[1], file: f.path });
    if (/\.env\.example$/.test(f.path)) for (const m of c.matchAll(/^([A-Z][A-Z0-9_]+)=/gm)) envVars.add(m[1]);
  }
  const uniq = (arr, key) => { const seen = new Set(); return arr.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); };
  return {
    languages, frameworks: [...frameworks], dependencies: [...dependencies].slice(0, 80), scripts,
    routes: uniq(routes, (r) => `${r.kind}:${r.method || ""}:${r.path}`).slice(0, 80),
    models: uniq(models, (m) => m.name).slice(0, 40), envVars: [...envVars].slice(0, 40),
    readmeClaims: (readme.match(/^[-*]\s+.{10,140}$/gm) || []).slice(0, 15), // unverified claims; analyzer must cross-check
  };
}
