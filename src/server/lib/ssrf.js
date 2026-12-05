// SSRF protection: only public http(s) targets, validated at DNS-resolution time and on every redirect hop.
import dns from "node:dns/promises";
import net from "node:net";
import { ApiError } from "./errors.js";
import { config } from "./config.js";

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === "::" || l === "::1") return true;
    const mapped = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return /^f[cd]/.test(l) || /^fe[89ab]/.test(l) || l.startsWith("ff");
  }
  return true;
}

export async function assertPublicUrl(raw, { allowPrivate = config.allowPrivateTargets } = {}) {
  let u;
  try { u = new URL(raw); } catch { throw new ApiError(400, "Invalid URL", "invalid_url"); }
  if (!["http:", "https:"].includes(u.protocol)) throw new ApiError(400, "Only http(s) URLs are allowed", "invalid_url");
  if (u.username || u.password) throw new ApiError(400, "URLs with embedded credentials are not allowed", "invalid_url");
  if (allowPrivate) return u;
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local"))
    throw new ApiError(400, "Internal hostnames are blocked (SSRF protection)", "ssrf_blocked");
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new ApiError(400, "Private or reserved IP addresses are blocked (SSRF protection)", "ssrf_blocked");
    return u;
  }
  let addrs;
  try { addrs = await dns.lookup(host, { all: true }); } catch { throw new ApiError(400, `Could not resolve host ${host}`, "dns_failed"); }
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address)))
    throw new ApiError(400, "Target resolves to a private or reserved address (SSRF protection)", "ssrf_blocked");
  return u;
}

/** fetch with SSRF validation on every redirect hop, timeout and a response size cap. */
export async function safeFetch(url, { method = "GET", headers = {}, timeoutMs = 15000, maxBytes = 5_000_000, maxRedirects = 4, binary = false } = {}) {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertPublicUrl(current);
    const res = await fetch(current, { method, headers, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("location");
      if (!loc) break;
      current = new URL(loc, current).toString();
      continue;
    }
    const reader = res.body?.getReader();
    const chunks = []; let total = 0;
    if (reader && method !== "HEAD") {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > maxBytes) { await reader.cancel(); break; }
        chunks.push(value);
      }
    }
    const buf = Buffer.concat(chunks);
    return { status: res.status, ok: res.ok, headers: res.headers, url: current, body: binary ? buf : buf.toString("utf8") };
  }
  throw new ApiError(400, "Too many redirects", "too_many_redirects");
}

export function hostAllowed(urlStr, allowedHosts) {
  try {
    const h = new URL(urlStr).hostname.toLowerCase();
    return allowedHosts.some((a) => h === a || h.endsWith("." + a));
  } catch { return false; }
}
