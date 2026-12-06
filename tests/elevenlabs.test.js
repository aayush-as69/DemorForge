import { test } from "node:test";
import assert from "node:assert/strict";
import { synthesizeEleven, listElevenVoices, validateElevenParams, FALLBACK_VOICES } from "../src/server/services/elevenlabs_service.js";
import { defaultProvider, resolveProvider, validateFor } from "../src/server/services/voice_service.js";
import { parseWav } from "../src/server/services/gnani_service.js";

const pcm = (n) => Buffer.alloc(n * 2, 1);
const ok = (buf) => ({ ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) });
const fail = (status, body = {}) => ({ ok: false, status, json: async () => body });
const P = { text: "Hello there.", voice: "21m00Tcm4TlvDq8ikWAM", model: "eleven_multilingual_v2", speed: 1 };
const noSleep = () => Promise.resolve();

test("elevenlabs: sends the documented request and wraps PCM as a 24 kHz mono WAV", async () => {
  let seen;
  const out = await synthesizeEleven(P, { apiKey: "k", baseUrl: "https://x.test", sleep: noSleep, fetchImpl: async (url, init) => { seen = { url, init }; return ok(pcm(24000)); } });
  assert.equal(seen.url, "https://x.test/v1/text-to-speech/21m00Tcm4TlvDq8ikWAM?output_format=pcm_24000");
  assert.equal(seen.init.headers["xi-api-key"], "k");
  const body = JSON.parse(seen.init.body);
  assert.equal(body.model_id, "eleven_multilingual_v2"); assert.equal(body.voice_settings.speed, 1); assert.equal(body.text, "Hello there.");
  const wav = parseWav(out.audio);
  assert.equal(wav.sampleRate, 24000); assert.equal(wav.channels, 1); assert.equal(wav.bits, 16);
  assert.ok(Math.abs(out.durationSec - 1) < 0.05);
  assert.equal(out.provider, "elevenlabs"); assert.equal(out.isMock, false);
});

test("elevenlabs: long text is split and the audio concatenated", async () => {
  let calls = 0;
  const out = await synthesizeEleven({ ...P, text: "A sentence here. ".repeat(400) }, { apiKey: "k", baseUrl: "https://x.test", sleep: noSleep, fetchImpl: async () => { calls++; return ok(pcm(2400)); } });
  assert.ok(calls >= 3); assert.ok(Math.abs(out.durationSec - calls * 0.1) < 0.05);
});

test("elevenlabs: retries 429 then succeeds; surfaces auth errors without retry", async () => {
  let n = 0;
  await synthesizeEleven(P, { apiKey: "k", baseUrl: "https://x.test", sleep: noSleep, fetchImpl: async () => (++n < 3 ? fail(429) : ok(pcm(2400))) });
  assert.equal(n, 3);
  n = 0;
  await assert.rejects(synthesizeEleven(P, { apiKey: "bad", baseUrl: "https://x.test", sleep: noSleep, fetchImpl: async () => { n++; return fail(401, { detail: { message: "Invalid API key" } }); } }), (e) => { assert.match(e.message, /API key is missing or invalid.*Invalid API key/); assert.equal(e.details.upstream, 401); return true; });
  assert.equal(n, 1);
});

test("elevenlabs: validation rejects bad model, voice and speed; missing key is a clear error", async () => {
  assert.throws(() => validateElevenParams({ ...P, model: "nope" }), /Unsupported ElevenLabs model/);
  assert.throws(() => validateElevenParams({ ...P, voice: "../etc" }), /voice ID/);
  assert.throws(() => validateElevenParams({ ...P, speed: 1.5 }), /between 0.7 and 1.2/);
  await assert.rejects(synthesizeEleven(P, { apiKey: "", sleep: noSleep }), /ELEVENLABS_API_KEY is not configured/);
});

test("elevenlabs: voice list uses the account's voices, and falls back safely", async () => {
  const live = await listElevenVoices({ apiKey: "k", baseUrl: "https://x.test", fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ voices: [{ voice_id: "abcdefghij1234567890", name: "Mine", labels: { gender: "female" } }, { voice_id: "bad id", name: "Junk" }] }) }) });
  assert.deepEqual(live.voices.map((v) => [v.id, v.name, v.gender]), [["abcdefghij1234567890", "Mine", "Female"]]); assert.equal(live.live, true);
  const denied = await listElevenVoices({ apiKey: "k", baseUrl: "https://x.test", fetchImpl: async () => fail(401) });
  assert.deepEqual(denied.voices, FALLBACK_VOICES); assert.equal(denied.live, false); assert.match(denied.note, /API key/);
  const down = await listElevenVoices({ apiKey: "k", baseUrl: "https://x.test", fetchImpl: async () => { throw new Error("net"); } });
  assert.deepEqual(down.voices, FALLBACK_VOICES);
  assert.equal((await listElevenVoices({ apiKey: "" })).live, false);
});

test("voice_service: provider resolution", () => {
  const saved = { g: process.env.GNANI_API_KEY, e: process.env.ELEVENLABS_API_KEY, v: process.env.VOICE_PROVIDER };
  const set = (k, v) => (v === undefined ? delete process.env[k] : (process.env[k] = v));
  try {
    set("GNANI_API_KEY", ""); set("ELEVENLABS_API_KEY", ""); set("VOICE_PROVIDER", undefined);
    assert.equal(defaultProvider(), "mock"); assert.equal(resolveProvider(undefined), "mock");
    assert.throws(() => resolveProvider("elevenlabs"), /ELEVENLABS_API_KEY is not configured/);
    assert.throws(() => resolveProvider("bogus"), /Unknown voice provider/);
    set("ELEVENLABS_API_KEY", "k"); assert.equal(defaultProvider(), "elevenlabs");
    set("GNANI_API_KEY", "g"); assert.equal(defaultProvider(), "gnani"); // auto: first configured
    set("VOICE_PROVIDER", "elevenlabs"); assert.equal(defaultProvider(), "elevenlabs");
    set("ELEVENLABS_API_KEY", ""); assert.equal(defaultProvider(), "gnani"); // preferred one has no key → falls back
    assert.equal(resolveProvider("gnani"), "gnani");
    assert.throws(() => validateFor("elevenlabs", { ...P, model: "timbre-v3.0" }), /Unsupported ElevenLabs model/);
  } finally { set("GNANI_API_KEY", saved.g); set("ELEVENLABS_API_KEY", saved.e); set("VOICE_PROVIDER", saved.v); }
});
