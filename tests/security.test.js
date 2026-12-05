import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import "./helpers.js";
import { config, validateConfig } from "../src/server/lib/config.js";
import { isPrivateIp, parseIPv6, guardedLookup, safeFetch } from "../src/server/lib/ssrf.js";
import { clientIp, checkOrigin } from "../src/server/lib/http.js";
import { sweepStaleWorkDirs } from "../src/server/lib/maintenance.js";
import { parseLimitedForm } from "../src/server/api/assets.js";

/** Runs fn with temporary environment overrides (undefined deletes the variable). */
async function withEnv(vars, fn) {
  const prev = {}; for (const k of Object.keys(vars)) { prev[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(prev)) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; } }
}
const req = (headers = {}, method = "POST") => new Request("http://localhost/api/x", { method, headers });

test("APP_SECRET is enforced in production but not in development", async () => {
  await withEnv({ NODE_ENV: "production", APP_SECRET: undefined }, () => assert.throws(() => config.appSecret, /APP_SECRET is required/));
  await withEnv({ NODE_ENV: "production", APP_SECRET: "change-me-to-a-long-random-string" }, () => assert.throws(() => config.appSecret, /placeholder/));
  await withEnv({ NODE_ENV: "production", APP_SECRET: "dev-only-insecure-secret-change-me" }, () => assert.throws(() => config.appSecret, /placeholder/));
  await withEnv({ NODE_ENV: "production", APP_SECRET: "too-short" }, () => assert.throws(() => config.appSecret, /at least 32/));
  const good = "k".repeat(16) + "Zx9!".repeat(8);
  await withEnv({ NODE_ENV: "production", APP_SECRET: good }, () => assert.equal(config.appSecret, good));
  await withEnv({ NODE_ENV: "development", APP_SECRET: undefined }, () => assert.ok(config.appSecret.length > 0));
});

test("validateConfig fails fast on unsafe or invalid configuration and lists every problem", async () => {
  const good = "k".repeat(16) + "Zx9!".repeat(8);
  const base = { NODE_ENV: "production", APP_SECRET: good, DATABASE_URL: "postgresql://x/y", ALLOW_PRIVATE_TARGETS: "false", MAX_UPLOAD_MB: undefined, MAX_CONCURRENT_RENDERS: undefined, TRUSTED_PROXY_COUNT: undefined, STORAGE_DRIVER: "local" };
  await withEnv(base, () => assert.doesNotThrow(() => validateConfig()));
  await withEnv({ ...base, ALLOW_PRIVATE_TARGETS: "true" }, () => assert.throws(() => validateConfig(), /not allowed in production/));
  await withEnv({ ...base, MAX_UPLOAD_MB: "lots", MAX_CONCURRENT_RENDERS: "0", TRUSTED_PROXY_COUNT: "-1" }, () => assert.throws(() => validateConfig(), (e) => /MAX_UPLOAD_MB/.test(e.message) && /MAX_CONCURRENT_RENDERS/.test(e.message) && /TRUSTED_PROXY_COUNT/.test(e.message)));
  await withEnv({ ...base, STORAGE_DRIVER: "s3", S3_BUCKET: "" }, () => assert.throws(() => validateConfig(), /S3_BUCKET/));
  await withEnv({ ...base, STORAGE_DRIVER: "ftp" }, () => assert.throws(() => validateConfig(), /STORAGE_DRIVER/));
  // NaN limits can no longer silently disable comparisons
  await withEnv({ MAX_UPLOAD_MB: "NaN" }, () => assert.throws(() => config.maxUploadBytes, /Invalid MAX_UPLOAD_MB/));
});

test("SSRF: every IPv6 spelling of a private/reserved IPv4 address is blocked", () => {
  const blocked = ["::ffff:127.0.0.1", "::ffff:7f00:1", "::FFFF:7F00:0001", "0:0:0:0:0:ffff:7f00:1", "::ffff:a00:1", "::ffff:c0a8:101", "::ffff:a9fe:a9fe", "::ffff:0:7f00:1", "::127.0.0.1", "::7f00:1", "64:ff9b::7f00:1", "64:ff9b::a00:1", "2002:7f00:1::", "2002:a9fe:a9fe::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "fe80::1", "fe80::1%eth0", "fd00::1", "fc00::1", "::1", "::", "ff02::1", "2001:db8::1", "[::1]", "127.0.0.1", "10.0.0.1", "169.254.169.254", "192.168.1.1", "172.16.0.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "not-an-ip"];
  for (const ip of blocked) assert.equal(isPrivateIp(ip), true, `${ip} must be blocked`);
  for (const ip of ["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111", "2001:4860:4860::8888", "::ffff:808:808", "64:ff9b::808:808"]) assert.equal(isPrivateIp(ip), false, `${ip} must be allowed`);
  assert.deepEqual(parseIPv6("::ffff:7f00:1"), [0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]);
  assert.deepEqual(parseIPv6("::ffff:127.0.0.1"), [0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]);
  assert.equal(parseIPv6("garbage"), null);
});

test("SSRF: connect-time lookup rejects private resolutions (DNS rebinding) unless explicitly allowed", async () => {
  await withEnv({ ALLOW_PRIVATE_TARGETS: "false" }, async () => {
    const r = await new Promise((resolve) => guardedLookup("localhost", { all: true }, (err, addrs) => resolve({ err, addrs })));
    assert.equal(r.err?.code, "ssrf_blocked");
    await assert.rejects(() => safeFetch("http://127.0.0.1:9/"), /SSRF|Private/i);
    await assert.rejects(() => safeFetch("http://[::ffff:7f00:1]:9/"), /SSRF|Private/i);
  });
  await withEnv({ ALLOW_PRIVATE_TARGETS: "true" }, async () => {
    const r = await new Promise((resolve) => guardedLookup("localhost", { all: true }, (err, addrs) => resolve({ err, addrs })));
    assert.equal(r.err, null); assert.ok(r.addrs.length);
  });
});

test("rate limiting ignores spoofed X-Forwarded-For unless a trusted proxy is configured", async () => {
  const spoof = req({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" });
  await withEnv({ TRUSTED_PROXY_COUNT: "0" }, () => assert.equal(clientIp(spoof), "direct"));
  // one trusted proxy: the address it appended (right-most) is used, never the client-supplied left-most entry
  await withEnv({ TRUSTED_PROXY_COUNT: "1" }, () => { assert.equal(clientIp(spoof), "203.0.113.9"); assert.equal(clientIp(req({ "x-forwarded-for": "6.6.6.6" })), "6.6.6.6"); assert.equal(clientIp(req()), "direct"); assert.equal(clientIp(req({ "x-forwarded-for": "<script>" })), "direct"); });
  await withEnv({ TRUSTED_PROXY_COUNT: "2" }, () => assert.equal(clientIp(req({ "x-forwarded-for": "1.2.3.4, 5.6.7.8, 9.9.9.9" })), "5.6.7.8"));
});

test("origin check: cross-site writes are blocked, forwarded host only trusted behind a proxy", async () => {
  await withEnv({ TRUSTED_PROXY_COUNT: "0" }, () => {
    assert.throws(() => checkOrigin(req({ origin: "https://evil.example", host: "app.example" })), /Cross-origin/);
    assert.throws(() => checkOrigin(req({ "sec-fetch-site": "cross-site" })), /Cross-origin/);
    assert.throws(() => checkOrigin(req({ origin: "https://app.example", host: "localhost", "x-forwarded-host": "app.example" })), /Cross-origin/); // header ignored without a trusted proxy
    assert.doesNotThrow(() => checkOrigin(req({ origin: "http://app.example", host: "app.example" })));
    assert.doesNotThrow(() => checkOrigin(req({}))); // non-browser client
    assert.doesNotThrow(() => checkOrigin(req({ origin: "https://evil.example" }, "GET")));
  });
  await withEnv({ TRUSTED_PROXY_COUNT: "1" }, () => assert.doesNotThrow(() => checkOrigin(req({ origin: "https://app.example", host: "internal:3000", "x-forwarded-host": "app.example" }))));
});

test("upload parser enforces a hard byte limit while streaming", async () => {
  const mk = (bytes) => { const f = new FormData(); f.set("file", new Blob([new Uint8Array(bytes)]), "a.bin"); const r = new Response(f); return new Request("http://localhost/up", { method: "POST", headers: { "content-type": r.headers.get("content-type") }, body: r.body, duplex: "half" }); };
  const tooLarge = () => Object.assign(new Error("big"), { status: 413 });
  const ok = await parseLimitedForm(mk(1000), 10_000, tooLarge); assert.equal(ok.get("file").size, 1000);
  await assert.rejects(() => parseLimitedForm(mk(50_000), 10_000, tooLarge), (e) => e.status === 413);
});

test("maintenance: only stale scratch directories are swept", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "df-sweep-")); const prev = process.env.STORAGE_DIR; process.env.STORAGE_DIR = root;
  try {
    const work = path.join(root, "_work"); fs.mkdirSync(path.join(work, "old"), { recursive: true }); fs.mkdirSync(path.join(work, "fresh"), { recursive: true });
    const old = new Date(Date.now() - 48 * 3_600_000); fs.utimesSync(path.join(work, "old"), old, old);
    assert.equal(sweepStaleWorkDirs(), 1);
    assert.equal(fs.existsSync(path.join(work, "old")), false); assert.equal(fs.existsSync(path.join(work, "fresh")), true);
  } finally { process.env.STORAGE_DIR = prev; }
});
