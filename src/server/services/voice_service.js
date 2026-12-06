// Voice provider selection. Gnani.ai and ElevenLabs are interchangeable per request; a labelled mock is the fallback
// when nothing is configured. Callers pass `provider` ("gnani" | "elevenlabs") or leave it out for the default.
import { ApiError } from "../lib/errors.js";
import { config } from "../lib/config.js";
import { MODELS as GNANI_MODELS, gnaniConfigured, synthesizeGnani, synthesizeMock, validateVoiceParams } from "./gnani_service.js";
import { ELEVEN_MODELS, elevenConfigured, synthesizeEleven, validateElevenParams } from "./elevenlabs_service.js";

export const PROVIDERS = ["gnani", "elevenlabs"];
export const PROVIDER_LABEL = { gnani: "Gnani.ai", elevenlabs: "ElevenLabs", mock: "MOCK provider" };
export const isConfigured = (p) => (p === "gnani" ? gnaniConfigured() : p === "elevenlabs" ? elevenConfigured() : false);
export const ALL_MODEL_IDS = [...Object.keys(GNANI_MODELS), ...Object.keys(ELEVEN_MODELS)];

/** The provider used when none is requested. "mock" only when no real provider has a key. */
export function defaultProvider() {
  const pref = config.voiceProvider;
  if (pref !== "auto" && isConfigured(pref)) return pref;
  return PROVIDERS.find(isConfigured) || "mock";
}

/** Resolves a requested provider. Asking for an unconfigured provider is an error (never a silent mock). */
export function resolveProvider(requested) {
  if (!requested) return defaultProvider();
  if (!PROVIDERS.includes(requested)) throw new ApiError(422, `Unknown voice provider "${requested}"`, "validation_error");
  if (!isConfigured(requested)) throw new ApiError(400, `${requested === "gnani" ? "GNANI_API_KEY" : "ELEVENLABS_API_KEY"} is not configured on this server`, `${requested}_not_configured`);
  return requested;
}

/** Defaults for a provider when the caller left model/voice out. */
export function defaultModel(provider) { return provider === "elevenlabs" ? (config.elevenlabs.model in ELEVEN_MODELS ? config.elevenlabs.model : "eleven_multilingual_v2") : (config.gnani.model in GNANI_MODELS ? config.gnani.model : "timbre-v3.0"); }

/** Validates model/voice/speed for the resolved provider. The mock accepts anything. */
export function validateFor(provider, params) {
  if (provider === "gnani") return validateVoiceParams(params);
  if (provider === "elevenlabs") return validateElevenParams(params);
  return { speed: Number(params.speed ?? 1) };
}

export async function synthesizeVoice(params, deps) {
  const provider = params.provider === "mock" ? "mock" : resolveProvider(params.provider);
  if (provider === "gnani") return synthesizeGnani(params, deps);
  if (provider === "elevenlabs") return synthesizeEleven(params, deps);
  return synthesizeMock(params);
}
