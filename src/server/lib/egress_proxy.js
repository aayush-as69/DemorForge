// Local forward proxy that Chromium is forced through. Chromium never resolves DNS itself for proxied requests:
// the proxy resolves each hostname with `guardedLookup` and connects to the validated address, so there is no
// window between "check" and "connect" for a DNS-rebinding answer to slip a private IP through.
import http from "node:http";
import net from "node:net";
import { guardedLookup } from "./ssrf.js";
import { log } from "./logger.js";

const HOP_BY_HOP = new Set(["proxy-connection", "proxy-authorization", "connection", "keep-alive", "te", "trailer", "transfer-encoding", "upgrade"]);

function parseHostPort(s, dflt) {
  const m = /^\[([^\]]+)\](?::(\d+))?$/.exec(s) || /^([^:]+)(?::(\d+))?$/.exec(s);
  return m ? { host: m[1], port: Number(m[2] || dflt) } : null;
}

/** Starts a filtering proxy on 127.0.0.1 (random port). Returns { server, port, blocked, close }. */
export async function startEgressProxy() {
  const stats = { blocked: 0 };
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    let u;
    try { u = new URL(req.url); } catch { res.writeHead(400).end(); return; }
    if (u.protocol !== "http:") { res.writeHead(400).end(); return; }
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP_BY_HOP.has(k)) headers[k] = v;
    const host = u.hostname.replace(/^\[|\]$/g, "");
    // Resolve + validate explicitly: Node skips the `lookup` option for IP-literal hosts, so relying on it would let
    // http://169.254.169.254/ through. Connect to the validated address and keep the original Host header.
    guardedLookup(host, {}, (err, address, family) => {
      if (err) {
        if (err.code === "ssrf_blocked") { stats.blocked++; log.warn("egress_blocked", { host }); }
        res.writeHead(err.code === "ssrf_blocked" ? 403 : 502).end(); return;
      }
      const up = http.request({ host: address, family, port: u.port || 80, method: req.method, path: u.pathname + u.search, headers }, (r) => {
        res.writeHead(r.statusCode, r.headers); r.pipe(res);
      });
      up.on("error", () => { if (!res.headersSent) res.writeHead(502).end(); else res.destroy(); });
      req.pipe(up);
    });
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  server.on("connect", (req, client, head) => {
    const t = parseHostPort(req.url, 443);
    if (!t || !t.port) { client.end("HTTP/1.1 400 Bad Request\r\n\r\n"); return; }
    guardedLookup(t.host, {}, (err, address, family) => {
      if (err) {
        if (err.code === "ssrf_blocked") { stats.blocked++; log.warn("egress_blocked", { host: t.host }); }
        client.end(`HTTP/1.1 ${err.code === "ssrf_blocked" ? 403 : 502} Blocked\r\n\r\n`); return;
      }
      const up = net.connect({ host: address, port: t.port, family }, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head?.length) up.write(head);
        up.pipe(client); client.pipe(up);
      });
      const kill = () => { up.destroy(); client.destroy(); };
      up.on("error", kill); client.on("error", kill);
      up.setTimeout(120_000, kill);
    });
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  return {
    server, port: server.address().port, stats,
    close: () => new Promise((resolve) => { for (const s of sockets) s.destroy(); server.close(() => resolve()); }),
  };
}
