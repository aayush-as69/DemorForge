// SSRF protection: only public http(s) targets, validated at DNS-resolution time and on every redirect hop.
import dns from "node:dns";
import dnsp from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import net from "node:net";
import { ApiError } from "./errors.js";
import { config } from "./config.js";

const isPrivateV4 = (a, b, c = 0) =>
  a === 0 || a === 10 || a === 127 || a >= 224 ||
  (a === 100 && b >= 64 && b <= 127) ||
  (a === 169 && b === 254) ||
  (a === 172 && b >= 16 && b <= 31) ||
  (a === 192 && b === 168) ||
  (a === 192 && b === 0 && (c === 0 || c === 2)) ||
  (a === 192 && b === 88 && c === 99) ||
  (a === 198 && (b === 18 || b === 19)) ||
  (a === 198 && b === 51 && c === 100) ||
  (a === 203 && b === 0 && c === 113);

/** Parses any valid IPv6 text form (compressed, zone id, embedded dotted IPv4) into eight 16-bit groups. Returns null if invalid. */
export function parseIPv6(input) {
  let ip = String(input).split("%")[0].toLowerCase();
  if (!net.isIPv6(ip)) return null;
  const dotted = ip.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    ip = ip.slice(0, ip.length - dotted[0].length) + ((a << 8) | b).toString(16) + ":" + ((c << 8) | d).toString(16);
  }
  const [head, tail] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined && tail ? tail.split(":") : [];
  const fill = ip.includes("::") ? new Array(8 - h.length - t.length).fill("0") : [];
  const groups = [...h, ...fill, ...t].map((g) => parseInt(g || "0", 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

const v4FromGroups = (hi, lo) => [hi >> 8, hi & 255, lo >> 8, lo & 255];

export function isPrivateIp(ip) {
  ip = String(ip).replace(/^\[|\]$/g, "");
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return isPrivateV4(a, b, c);
  }
  const g = parseIPv6(ip);
  if (!g) return true; // not a valid IP literal: fail closed
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g7 === 1) return true; // ::1
  const zeros5 = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  // IPv4-mapped (::ffff:a.b.c.d / ::ffff:7f00:1) and deprecated IPv4-compatible (::a.b.c.d)
  if (zeros5 && (g5 === 0xffff || g5 === 0)) return isPrivateV4(...v4FromGroups(g6, g7).slice(0, 3));
  // IPv4-translated ::ffff:0:a.b.c.d (RFC 2765)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) return isPrivateV4(...v4FromGroups(g6, g7).slice(0, 3));
  // NAT64 64:ff9b::/96 and local-use 64:ff9b:1::/48 — embeds an IPv4 address, or is local-use space
  if (g0 === 0x64 && g1 === 0xff9b) return g2 !== 0 || g3 !== 0 || g4 !== 0 || g5 !== 0 ? true : isPrivateV4(...v4FromGroups(g6, g7).slice(0, 3));
  if (g0 === 0x2002) return isPrivateV4(...v4FromGroups(g1, g2).slice(0, 3)); // 6to4 embeds IPv4
  if (g0 === 0x2001 && g1 === 0) return true; // Teredo
  if (g0 === 0x2001 && g1 === 0xdb8) return true; // documentation
  if (g0 === 0x2001 && g1 >= 0x10 && g1 <= 0x2f) return true; // ORCHID / benchmarking
  if (g0 === 0x100 && g1 === 0 && g2 === 0 && g3 === 0) return true; // discard-only 100::/64
  if ((g0 & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((g0 & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g0 & 0xffc0) === 0xfec0) return true; // deprecated site-local fec0::/10
  if ((g0 & 0xff00) === 0xff00) return true; // multicast
  return false;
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
  try { addrs = await dnsp.lookup(host, { all: true }); } catch { throw new ApiError(400, `Could not resolve host ${host}`, "dns_failed"); }
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address)))
    throw new ApiError(400, "Target resolves to a private or reserved address (SSRF protection)", "ssrf_blocked");
  return u;
}

/**
 * dns.lookup replacement that validates every resolved address at CONNECT time. Because the socket connects to the
 * address returned here, a hostname cannot resolve to something different between validation and connection
 * (DNS rebinding); TLS SNI and certificate verification still use the original hostname.
 */
export function guardedLookup(hostname, options, cb) {
  if (typeof options === "function") { cb = options; options = {}; }
  const allowPrivate = config.allowPrivateTargets;
  dns.lookup(hostname, { ...(options || {}), all: true }, (err, addrs) => {
    if (err) return cb(err);
    const list = Array.isArray(addrs) ? addrs : [{ address: addrs, family: net.isIPv6(addrs) ? 6 : 4 }];
    if (!allowPrivate && (!list.length || list.some((a) => isPrivateIp(a.address)))) {
      const e = new Error("Target resolves to a private or reserved address (SSRF protection)"); e.code = "ssrf_blocked"; return cb(e);
    }
    if (options?.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

function decode(buf, enc) {
  try {
    if (enc === "gzip" || enc === "x-gzip") return zlib.gunzipSync(buf);
    if (enc === "deflate") return zlib.inflateSync(buf);
    if (enc === "br") return zlib.brotliDecompressSync(buf);
  } catch { /* fall through to raw bytes */ }
  return buf;
}

function requestOnce(u, { method, headers, timeoutMs, maxBytes }) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(u, { method, headers: { "user-agent": "DemoForge/1.0", "accept-encoding": "gzip, deflate, br", ...headers }, lookup: guardedLookup, timeout: timeoutMs }, (res) => {
      const chunks = []; let total = 0;
      const finish = () => {
        const h = new Headers(); for (const [k, val] of Object.entries(res.headers)) if (val !== undefined) h.set(k, Array.isArray(val) ? val.join(", ") : val);
        resolve({ status: res.statusCode, headers: h, raw: Buffer.concat(chunks), encoding: String(res.headers["content-encoding"] || "").toLowerCase() });
      };
      if (method === "HEAD") { res.resume(); return finish(); }
      res.on("data", (c) => { total += c.length; if (total > maxBytes) { res.destroy(); finish(); } else chunks.push(c); });
      res.on("end", finish); res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("Request timed out"), { code: "ETIMEDOUT" })));
    req.on("error", (e) => reject(e.code === "ssrf_blocked" ? new ApiError(400, e.message, "ssrf_blocked") : e));
    req.end();
  });
}

/** HTTP(S) GET/HEAD with SSRF validation on every redirect hop AND at connect time, a timeout and a response size cap. */
export async function safeFetch(url, { method = "GET", headers = {}, timeoutMs = 15000, maxBytes = 5_000_000, maxRedirects = 4, binary = false } = {}) {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const u = await assertPublicUrl(current);
    const res = await requestOnce(u, { method, headers, timeoutMs, maxBytes });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("location");
      if (!loc) break;
      current = new URL(loc, current).toString();
      continue;
    }
    const buf = decode(res.raw, res.encoding);
    return { status: res.status, ok: res.status >= 200 && res.status < 300, headers: res.headers, url: current, body: binary ? buf : buf.toString("utf8") };
  }
  throw new ApiError(400, "Too many redirects", "too_many_redirects");
}

export function hostAllowed(urlStr, allowedHosts) {
  try {
    const h = new URL(urlStr).hostname.toLowerCase();
    return allowedHosts.some((a) => h === a || h.endsWith("." + a));
  } catch { return false; }
}
