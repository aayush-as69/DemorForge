import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { startEgressProxy } from "../src/server/lib/egress_proxy.js";

const connect = (port, target) => new Promise((resolve) => {
  const s = net.connect(port, "127.0.0.1", () => s.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
  s.once("data", (d) => { resolve(String(d).split("\r\n")[0]); s.destroy(); });
});

test("egress proxy: private targets are refused for CONNECT and plain HTTP", async () => {
  const prev = process.env.ALLOW_PRIVATE_TARGETS; process.env.ALLOW_PRIVATE_TARGETS = "false";
  const p = await startEgressProxy();
  try {
    for (const t of ["127.0.0.1:443", "169.254.169.254:80", "[::1]:443", "10.0.0.5:443", "localhost:443"]) assert.match(await connect(p.port, t), /403/, t);
    const status = await new Promise((resolve) => {
      const r = http.request({ host: "127.0.0.1", port: p.port, path: "http://169.254.169.254/latest/meta-data", headers: { host: "169.254.169.254" } }, (res) => { resolve(res.statusCode); res.resume(); });
      r.end();
    });
    assert.equal(status, 403);
    assert.ok(p.stats.blocked >= 5, String(p.stats.blocked));
  } finally { if (prev === undefined) delete process.env.ALLOW_PRIVATE_TARGETS; else process.env.ALLOW_PRIVATE_TARGETS = prev; await p.close(); }
});

test("egress proxy: tunnels to an allowed target when private targets are permitted", async () => {
  const prev = process.env.ALLOW_PRIVATE_TARGETS; process.env.ALLOW_PRIVATE_TARGETS = "true";
  const origin = http.createServer((q, r) => r.end("hello")).listen(0, "127.0.0.1");
  await new Promise((r) => origin.once("listening", r));
  const p = await startEgressProxy();
  try {
    const body = await new Promise((resolve, reject) => {
      http.get({ host: "127.0.0.1", port: p.port, path: `http://127.0.0.1:${origin.address().port}/`, headers: { host: `127.0.0.1:${origin.address().port}` } }, (res) => {
        let b = ""; res.on("data", (c) => (b += c)); res.on("end", () => resolve(b));
      }).on("error", reject);
    });
    assert.equal(body, "hello");
  } finally { if (prev === undefined) delete process.env.ALLOW_PRIVATE_TARGETS; else process.env.ALLOW_PRIVATE_TARGETS = prev; await p.close(); origin.close(); }
});
