import { ApiError } from "./errors.js";
import { log } from "./logger.js";
import { rateLimit } from "./ratelimit.js";
import { getSessionUser } from "./auth.js";
import { config } from "./config.js";

export { ApiError };

/** Route table builder: r("POST", "/projects/:id/analyze", handler, { public, limit: [key, max, windowMs] }) */
export const r = (method, pattern, handler, opts = {}) => {
  const keys = [];
  const rx = new RegExp("^" + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "/?$");
  return { method, rx, keys, handler, opts, pattern };
};

/**
 * Client address for rate limiting. X-Forwarded-For is client-controlled unless a trusted reverse proxy appends to it,
 * so it is only consulted when TRUSTED_PROXY_COUNT > 0, and then only the entry added by the outermost trusted proxy is used
 * (the Nth address from the right) — never the spoofable left-most one. With no trusted proxy every request shares the "direct" bucket.
 */
export function clientIp(req) {
  const n = config.trustedProxies;
  if (n > 0) {
    const chain = (req.headers.get("x-forwarded-for") || "").split(",").map((x) => x.trim()).filter(Boolean);
    const ip = chain[chain.length - n];
    if (ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip)) return ip;
  }
  return "direct";
}

export function checkOrigin(req) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site") throw new ApiError(403, "Cross-origin request blocked", "csrf");
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients (curl, tests) — session cookies are SameSite=Lax so browsers always send Origin on cross-site writes
  const host = (config.trustedProxies > 0 && req.headers.get("x-forwarded-host")) || req.headers.get("host");
  try { if (new URL(origin).host !== host) throw 0; } catch { throw new ApiError(403, "Cross-origin request blocked", "csrf"); }
}

export function createHandler(routes) {
  return async function handle(req, path) {
    const cookies = [];
    try {
      checkOrigin(req);
      const route = routes.find((rt) => rt.method === req.method && rt.rx.test(path));
      if (!route) {
        if (routes.some((rt) => rt.rx.test(path))) throw new ApiError(405, "Method not allowed", "method_not_allowed");
        throw new ApiError(404, "Endpoint not found", "not_found");
      }
      const m = path.match(route.rx);
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const ip = clientIp(req);
      let user = null;
      if (route.opts.public) rateLimit(`pub:${ip}:${route.pattern}`, route.opts.limit?.[1] ?? 20, route.opts.limit?.[2] ?? 60_000);
      else {
        user = await getSessionUser(req);
        if (!user) throw new ApiError(401, "Authentication required", "unauthenticated");
        rateLimit(`u:${user.id}`, 600, 60_000);
        if (route.opts.limit) rateLimit(`u:${user.id}:${route.opts.limit[0]}`, route.opts.limit[1], route.opts.limit[2]);
      }
      const url = new URL(req.url);
      const ctx = {
        req, params, user, ip,
        query: Object.fromEntries(url.searchParams),
        setCookie: (c) => cookies.push(c),
        json: async () => { try { return await req.json(); } catch { throw new ApiError(400, "Request body must be valid JSON", "invalid_json"); } },
      };
      const out = await route.handler(ctx);
      let res;
      if (out instanceof Response) res = out;
      else res = Response.json(out ?? { ok: true });
      for (const c of cookies) res.headers.append("set-cookie", c);
      return res;
    } catch (e) {
      if (e instanceof ApiError) return Response.json({ error: e.message, code: e.code, details: e.details }, { status: e.status });
      log.error("unhandled_api_error", { path, method: req.method, error: e.message, stack: String(e.stack).split("\n").slice(0, 4).join(" | ") });
      return Response.json({ error: "Internal server error", code: "internal_error" }, { status: 500 });
    }
  };
}
