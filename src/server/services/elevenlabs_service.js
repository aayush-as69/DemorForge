// ElevenLabs Text-to-Speech — REST API.
// Docs: https://elevenlabs.io/docs/api-reference/text-to-speech/convert
//   POST {base}/v1/text-to-speech/{voice_id}?output_format=pcm_24000    header: xi-api-key
//   body: { text, model_id, voice_settings: { speed, stability, similarity_boost } }  →  raw 16-bit mono PCM @ 24 kHz
//   GET  {base}/v1/voices  → the account's voices (needs the "voices_read" key permission; we fall back to a short built-in list).
import { ApiError } from "../lib/errors.js";
import { config } from "../lib/config.js";
import { wavDuration } from "./media_service.js";
import { buildWav, splitText } from "./gnani_service.js";

export const ELEVEN_MODELS = {
  eleven_multilingual_v2: { label: "Multilingual v2 (highest quality)", speed: { min: 0.7, max: 1.2 } },
  eleven_turbo_v2_5: { label: "Turbo v2.5 (fast, 32 languages)", speed: { min: 0.7, max: 1.2 } },
  eleven_flash_v2_5: { label: "Flash v2.5 (lowest latency)", speed: { min: 0.7, max: 1.2 } },
};
// Premade voices that exist on every account. The live list from the API replaces this when the key may read voices.
export const FALLBACK_VOICES = [
  { id: "21m00Tcm4TlvDq8ikWAM", name: "Rachel", gender: "Female" },
  { id: "pNInz6obpgDQGcFmaJgB", name: "Adam", gender: "Male" },
];
export const elevenConfigured = () => !!config.elevenlabs.apiKey;
const VOICE_ID = /^[A-Za-z0-9]{10,40}$/;

const ERR = {
  400: "ElevenLabs rejected the request (invalid text, voice, model or speed)",
  401: "ElevenLabs API key is missing or invalid",
  402: "ElevenLabs plan does not allow this request (a paid plan is needed for this voice)",
  403: "ElevenLabs API key is not allowed to do this (check its permissions)",
  404: "That ElevenLabs voice was not found on this account. Pick a voice from the list",
  422: "ElevenLabs could not process the request (check the voice and model)",
  429: "ElevenLabs rate limit or concurrency limit reached. Wait a moment and try again",
};

export function validateElevenParams({ model, voice, speed }) {
  if (!ELEVEN_MODELS[model]) throw new ApiError(422, `Unsupported ElevenLabs model "${model}"`, "validation_error");
  if (!VOICE_ID.test(String(voice || ""))) throw new ApiError(422, "Choose an ElevenLabs voice (a voice ID is 10–40 letters and digits)", "validation_error");
  const sp = Number(speed ?? 1); const { min, max } = ELEVEN_MODELS[model].speed;
  if (!(sp >= min && sp <= max)) throw new ApiError(422, `Speed for ${model} must be between ${min} and ${max}`, "validation_error");
  return { speed: sp };
}

/** Voices available to the key. Never throws: on any failure it returns the fallback list plus a note. */
export async function listElevenVoices({ fetchImpl = fetch, apiKey = config.elevenlabs.apiKey, baseUrl = config.elevenlabs.baseUrl } = {}) {
  if (!apiKey) return { voices: FALLBACK_VOICES, live: false, note: "ELEVENLABS_API_KEY is not set." };
  try {
    const res = await fetchImpl(`${baseUrl}/v1/voices`, { headers: { "xi-api-key": apiKey }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return { voices: FALLBACK_VOICES, live: false, note: res.status === 401 ? ERR[401] : `Could not load your voice list (HTTP ${res.status}); showing default voices. You can still use them.` };
    const j = await res.json();
    const voices = (j.voices || []).filter((x) => VOICE_ID.test(x.voice_id || "")).map((x) => ({ id: x.voice_id, name: x.name, gender: x.labels?.gender ? String(x.labels.gender).replace(/^./, (c) => c.toUpperCase()) : "Voice", category: x.category }));
    return voices.length ? { voices, live: true, note: "" } : { voices: FALLBACK_VOICES, live: false, note: "Your account returned no voices; showing default voices." };
  } catch { return { voices: FALLBACK_VOICES, live: false, note: "Could not reach ElevenLabs to load your voices; showing default voices." }; }
}

async function synthChunk(text, p, { fetchImpl, apiKey, baseUrl, sleep }) {
  const url = `${baseUrl}/v1/text-to-speech/${encodeURIComponent(p.voice)}?output_format=pcm_24000`;
  const body = { text, model_id: p.model, voice_settings: { speed: p.speed, stability: 0.5, similarity_boost: 0.75 } };
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json", "xi-api-key": apiKey, accept: "audio/pcm" }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
    if (res.status === 429 && attempt < 3) { await sleep(1500 * (attempt + 1)); continue; }
    if (!res.ok) {
      let detail = ""; try { const j = await res.json(); detail = j?.detail?.message || j?.detail?.status || (typeof j?.detail === "string" ? j.detail : "") || j?.message || ""; } catch { /* not JSON */ }
      throw new ApiError(res.status === 429 ? 429 : 502, `${ERR[res.status] || `ElevenLabs error ${res.status}`}${detail ? `: ${String(detail).slice(0, 200)}` : ""}`, "elevenlabs_error", { upstream: res.status });
    }
    const pcm = Buffer.from(await res.arrayBuffer());
    if (pcm.length < 2) throw new ApiError(502, "ElevenLabs returned no audio", "elevenlabs_error");
    return pcm.subarray(0, pcm.length - (pcm.length % 2));
  }
  throw new ApiError(429, ERR[429], "elevenlabs_error");
}

export async function synthesizeEleven(params, { fetchImpl = fetch, apiKey = config.elevenlabs.apiKey, baseUrl = config.elevenlabs.baseUrl, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!apiKey) throw new ApiError(400, "ELEVENLABS_API_KEY is not configured", "elevenlabs_not_configured");
  const { speed } = validateElevenParams(params);
  const p = { ...params, speed };
  const pcm = [];
  for (const part of splitText(params.text, 2500)) pcm.push(await synthChunk(part, p, { fetchImpl, apiKey, baseUrl, sleep }));
  const audio = buildWav(Buffer.concat(pcm), 24000, 1, 16);
  return { audio, ext: "wav", mime: "audio/wav", durationSec: wavDuration(audio), provider: "elevenlabs", isMock: false, model: p.model };
}
