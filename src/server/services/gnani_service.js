// Gnani.ai (Vachana) Text-to-Speech — REST API.
// Docs: https://docs.gnani.ai/api/TTS/tts-inference   (POST https://api.vachana.ai/api/v1/tts/inference)
// Auth header: X-API-Key-ID. Body: { text, voice, model, language, speed, audio_config{sample_rate,num_channels,sample_width,encoding,container} }
// Limits: text <= 2048 chars/request; speed 0.8–1.2 (timbre-v3.0) or 0.85–1.15 (timbre-v2.5); ~1 request/second on free plans.
import { ApiError } from "../lib/errors.js";
import { config } from "../lib/config.js";
import { wavDuration } from "./media_service.js";

export const LANGUAGES = [
  { code: "en-IN", label: "English (India)" }, { code: "hi-IN", label: "Hindi" }, { code: "ta-IN", label: "Tamil" }, { code: "te-IN", label: "Telugu" },
  { code: "kn-IN", label: "Kannada" }, { code: "ml-IN", label: "Malayalam" }, { code: "mr-IN", label: "Marathi" }, { code: "pa-IN", label: "Punjabi" },
  { code: "bn-IN", label: "Bengali" }, { code: "gu-IN", label: "Gujarati" }, { code: "auto", label: "Auto-detect from script" },
];
const V3 = {
  Female: ["Anitasingh", "Chetana", "Kalpana", "Lakshmi", "Lakshmidevi", "Neelam", "Priyasharm", "Rajni", "Rekha", "Riyaa", "Shivani", "Shruthi", "Sneha", "Sohini", "Sunaina", "Swathi", "Tarika", "Vasudha"],
  Male: ["Arko", "Avinash", "Devansh", "Harshad", "Mahendra", "Manjunath", "Nitin", "Prakash", "Rahulmehta", "Rajeev", "Rakesh", "Santosh", "Shubham", "Vikramdasu", "Vinod", "Yashraj"],
};
const V25 = [
  ["Kaveri", "Female", "en-IN"], ["Trupti", "Female", "en-IN"], ["Devika", "Female", "en-IN"], ["Pranav", "Male", "en-IN"], ["Shlok", "Male", "en-IN"], ["Girish", "Male", "en-IN"],
  ["Nalini", "Female", "hi-IN"], ["Bhavna", "Female", "hi-IN"], ["Yashvi", "Female", "hi-IN"], ["Urmila", "Female", "hi-IN"], ["Jwala", "Female", "hi-IN"], ["Chitra", "Female", "hi-IN"], ["Ambuja", "Female", "hi-IN"],
  ["Deepak", "Male", "hi-IN"], ["Roopesh", "Male", "hi-IN"], ["Vikrant", "Male", "hi-IN"], ["Hemraj", "Male", "hi-IN"], ["Jalaj", "Male", "hi-IN"], ["Omkar", "Male", "hi-IN"], ["Poorvi", "Female", "hi-en"],
  ["Asmita", "Female", "ta-IN"], ["Trisha", "Female", "ta-IN"], ["Brinda", "Female", "ta-IN"], ["Vedika", "Female", "ta-IN"], ["Noopur", "Female", "ta-IN"],
  ["Suhana", "Female", "te-IN"], ["Lehara", "Female", "te-IN"], ["Lavanya", "Female", "te-IN"], ["Yukti", "Female", "te-IN"], ["Varuni", "Female", "te-IN"],
  ["Saanvi", "Female", "kn-IN"], ["Kavin", "Male", "kn-IN"], ["Reshma", "Female", "ml-IN"], ["Riyaan", "Male", "ml-IN"], ["Zahira", "Female", "mr-IN"], ["Ishaan", "Male", "mr-IN"],
  ["Kirra", "Female", "bn-IN"], ["Dhruva", "Male", "bn-IN"], ["Falak", "Female", "gu-IN"], ["Veera", "Male", "gu-IN"], ["Mehuli", "Female", "pa-IN"], ["Zayan", "Male", "pa-IN"],
];
export const MODELS = {
  "timbre-v3.0": { label: "Timbre v3.0", speed: { min: 0.8, max: 1.2 }, voices: Object.entries(V3).flatMap(([gender, names]) => names.map((name) => ({ name, gender }))) },
  "timbre-v2.5": { label: "Timbre v2.5", speed: { min: 0.85, max: 1.15 }, voices: V25.map(([name, gender, language]) => ({ name, gender, language })) },
};
export const gnaniConfigured = () => !!config.gnani.apiKey;

export function splitText(text, max = 2000) {
  const t = String(text).trim();
  if (t.length <= max) return [t];
  const sentences = t.match(/[^.!?।]+[.!?।]*\s*/g) || [t];
  const parts = []; let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > max && cur) { parts.push(cur.trim()); cur = ""; }
    if (s.length > max) { for (let i = 0; i < s.length; i += max) parts.push(s.slice(i, i + max).trim()); } else cur += s;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

export function parseWav(buf) {
  if (buf.length < 44 || buf.subarray(0, 4).toString() !== "RIFF") throw new Error("Not a WAV file");
  let off = 12, fmt = null, data = null;
  while (off + 8 <= buf.length) {
    const id = buf.subarray(off, off + 4).toString(); let size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") fmt = { channels: buf.readUInt16LE(off + 10), sampleRate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    if (id === "data") { if (size === 0xffffffff || off + 8 + size > buf.length) size = buf.length - off - 8; data = buf.subarray(off + 8, off + 8 + size); break; }
    off += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error("Malformed WAV");
  return { ...fmt, data };
}
export function buildWav(pcm, sampleRate = 24000, channels = 1, bits = 16) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE((sampleRate * channels * bits) / 8, 28); h.writeUInt16LE((channels * bits) / 8, 32); h.writeUInt16LE(bits, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export function validateVoiceParams({ model, voice, language, speed }) {
  const m = MODELS[model];
  if (!m) throw new ApiError(422, `Unsupported Gnani model "${model}"`, "validation_error");
  if (!m.voices.some((v) => v.name === voice)) throw new ApiError(422, `Voice "${voice}" is not in the ${model} catalogue (voices are not shared between models)`, "validation_error");
  if (!LANGUAGES.some((l) => l.code === language) && !(language === "hi-en" && model === "timbre-v2.5")) throw new ApiError(422, `Unsupported language "${language}"`, "validation_error");
  const sp = Number(speed ?? 1);
  if (!(sp >= m.speed.min && sp <= m.speed.max)) throw new ApiError(422, `Speed for ${model} must be between ${m.speed.min} and ${m.speed.max}`, "validation_error");
  return { speed: sp };
}

const ERR = { 400: "Gnani rejected the request (invalid text, voice, model, language or speed)", 401: "Gnani API key is missing or invalid", 402: "Gnani account has insufficient credit", 403: "Gnani API key lacks the Text-to-Speech scope", 429: "Gnani rate limit reached (free plans allow ~1 request/second)" };

async function synthChunk(text, p, { fetchImpl, apiKey, baseUrl, sleep }) {
  const body = { text, voice: p.voice, model: p.model, language: p.language, speed: p.speed, audio_config: { sample_rate: 24000, num_channels: 1, sample_width: 2, encoding: "linear_pcm", container: "wav" } };
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetchImpl(`${baseUrl}/api/v1/tts/inference`, { method: "POST", headers: { "content-type": "application/json", "x-api-key-id": apiKey }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
    if (res.status === 429 && attempt < 3) { await sleep(1200 * (attempt + 1)); continue; }
    if (!res.ok) {
      let detail = ""; try { const j = await res.json(); detail = j?.detail?.message || j?.detail || j?.message || ""; if (typeof detail !== "string") detail = JSON.stringify(detail); } catch { /* not json */ }
      throw new ApiError(res.status === 429 ? 429 : 502, `${ERR[res.status] || `Gnani error ${res.status}`}${detail ? `: ${detail.slice(0, 200)}` : ""}`, "gnani_error");
    }
    return Buffer.from(await res.arrayBuffer());
  }
  throw new ApiError(429, ERR[429], "gnani_error");
}

export async function synthesizeGnani(params, { fetchImpl = fetch, apiKey = config.gnani.apiKey, baseUrl = config.gnani.baseUrl, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!apiKey) throw new ApiError(400, "GNANI_API_KEY is not configured", "gnani_not_configured");
  const { speed } = validateVoiceParams(params);
  const p = { ...params, speed };
  const parts = splitText(params.text, 2000);
  const wavs = [];
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) await sleep(1100); // respect 1 req/sec
    wavs.push(parseWav(await synthChunk(parts[i], p, { fetchImpl, apiKey, baseUrl, sleep })));
  }
  const audio = wavs.length === 1 ? buildWav(wavs[0].data, wavs[0].sampleRate, wavs[0].channels, wavs[0].bits) : buildWav(Buffer.concat(wavs.map((w) => w.data)), wavs[0].sampleRate, wavs[0].channels, wavs[0].bits);
  return { audio, ext: "wav", mime: "audio/wav", durationSec: wavDuration(audio), provider: "gnani", isMock: false, model: p.model };
}

/** MOCK provider for development without credentials. NOT Gnani output: it emits syllable-like blips timed to the text. */
export function synthesizeMock({ text, speed = 1 }) {
  const rate = 24000; const words = String(text).match(/\S+/g) || ["x"];
  const segs = [];
  for (const w of words) {
    const dur = Math.min(0.9, 0.12 + w.length * 0.045) / Math.max(0.5, speed);
    const n = Math.floor(dur * rate); const b = Buffer.alloc(n * 2); const f = 160 + (w.charCodeAt(0) % 7) * 18;
    for (let i = 0; i < n; i++) { const env = Math.sin((Math.PI * i) / n); b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * f * i) / rate) * 2200 * env), i * 2); }
    segs.push(b, Buffer.alloc(Math.floor(0.09 * rate / Math.max(0.5, speed)) * 2));
    if (/[.!?]$/.test(w)) segs.push(Buffer.alloc(Math.floor(0.28 * rate) * 2));
  }
  const audio = buildWav(Buffer.concat(segs), rate);
  return { audio, ext: "wav", mime: "audio/wav", durationSec: wavDuration(audio), provider: "mock", isMock: true, model: "mock" };
}

export async function synthesize(params, deps) {
  if (gnaniConfigured() || deps?.apiKey) return synthesizeGnani(params, deps);
  return synthesizeMock(params);
}
