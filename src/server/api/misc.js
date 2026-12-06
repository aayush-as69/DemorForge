import { r } from "../lib/http.js";
import { config } from "../lib/config.js";
import { llmStatus } from "../lib/llm.js";
import { playwrightStatus } from "../services/browser_agent.js";
import { FFMPEG, FFPROBE, run } from "../services/media_service.js";
import { gnaniConfigured } from "../services/gnani_service.js";
import { elevenConfigured } from "../services/elevenlabs_service.js";
import { defaultProvider } from "../services/voice_service.js";

export const miscRoutes = [
  r("GET", "/settings/status", async () => {
    let ffmpeg = { available: false };
    try { const o = await run(FFMPEG, ["-version"], { timeoutMs: 10_000 }); ffmpeg = { available: true, version: o.stdout.split("\n")[0] }; } catch { /* leave unavailable */ }
    return {
      llm: llmStatus(),
      gnani: { configured: gnaniConfigured(), provider: gnaniConfigured() ? "gnani" : "mock", model: config.gnani.model, baseUrl: config.gnani.baseUrl },
      elevenlabs: { configured: elevenConfigured(), model: config.elevenlabs.model, baseUrl: config.elevenlabs.baseUrl },
      voice: { defaultProvider: defaultProvider() },
      github: { tokenConfigured: !!config.githubToken },
      storage: { driver: config.storage.driver === "s3" && config.storage.bucket ? "s3" : "local" },
      ffmpeg, playwright: await playwrightStatus(),
      limits: { maxUploadMB: Math.round(config.maxUploadBytes / 1048576), maxConcurrentRenders: config.maxConcurrentRenders, maxVideoSeconds: config.maxVideoSeconds },
      secrets: { appSecretConfigured: !!process.env.APP_SECRET, ssrfProtection: !config.allowPrivateTargets },
    };
  }),
];
export const _paths = [FFPROBE];
