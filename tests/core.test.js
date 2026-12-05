import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "../src/server/lib/auth.js";
import { isPrivateIp, assertPublicUrl, hostAllowed } from "../src/server/lib/ssrf.js";
import { encryptSecret, decryptSecret } from "../src/server/lib/crypto.js";
import { rateLimit } from "../src/server/lib/ratelimit.js";
import { sniffMime, validateUpload, wavDuration } from "../src/server/services/media_service.js";
import { keyToPath } from "../src/server/services/storage_service.js";
import { parse, v } from "../src/server/lib/validate.js";
import "./helpers.js";

test("password hashing verifies and rejects", async () => {
  const h = await hashPassword("correct horse");
  assert.ok(await verifyPassword("correct horse", h));
  assert.ok(!(await verifyPassword("wrong", h)));
});
test("SSRF: private/reserved targets blocked, public allowed", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.5", "172.16.9.9", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1", "100.64.0.1"]) assert.ok(isPrivateIp(ip), ip);
  assert.ok(!isPrivateIp("8.8.8.8"));
  for (const u of ["http://localhost:3000", "http://127.0.0.1/x", "http://169.254.169.254/latest", "http://[::1]/", "ftp://example.com", "http://user:pw@example.com", "http://foo.internal/"]) await assert.rejects(assertPublicUrl(u, { allowPrivate: false }), u);
  await assert.doesNotReject(assertPublicUrl("https://8.8.8.8/", { allowPrivate: false }));
  assert.ok(hostAllowed("https://app.example.com/x", ["example.com"]));
  assert.ok(!hostAllowed("https://evil.com/x", ["example.com"]));
});
test("secrets encrypt/decrypt round-trip and are not plaintext", () => {
  const e = encryptSecret("hunter2"); assert.ok(!e.includes("hunter2")); assert.equal(decryptSecret(e), "hunter2");
});
test("rate limiter blocks after max", () => {
  for (let i = 0; i < 3; i++) rateLimit("t1", 3, 1000);
  assert.throws(() => rateLimit("t1", 3, 1000), /Rate limit/);
});
test("upload validation uses magic bytes, not client type", () => {
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(20)]);
  assert.equal(sniffMime(png), "image/png");
  assert.equal(validateUpload({ kind: "screenshot", buf: png, size: png.length }), "image/png");
  assert.throws(() => validateUpload({ kind: "recording", buf: png, size: png.length }), /video file/);
  assert.throws(() => validateUpload({ kind: "screenshot", buf: Buffer.from("<svg onload=alert(1)></svg>   "), size: 30 }), /Unrecognised/);
});
test("storage keys cannot escape the storage root", () => {
  assert.throws(() => keyToPath("../etc/passwd")); assert.throws(() => keyToPath("/etc/passwd"));
  assert.ok(keyToPath("a/b.png").includes("a"));
});
test("validation layer reports field errors", () => {
  assert.throws(() => parse({ email: v.str({ min: 3 }), n: v.num({ max: 5 }) }, { n: 9 }), /email is required; n must be <= 5/);
  assert.deepEqual(parse({ n: v.num({ default: 2 }) }, {}), { n: 2 });
});
test("wavDuration reads PCM length", async () => {
  const { synthesizeMock } = await import("../src/server/services/gnani_service.js");
  const m = synthesizeMock({ text: "hello world this is a test" });
  assert.ok(Math.abs(wavDuration(m.audio) - m.durationSec) < 0.01 && m.durationSec > 1);
});
