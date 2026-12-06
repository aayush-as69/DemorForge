// Central, lazy configuration. Secrets are read from the environment only and never sent to the browser.
const env = (k, d = "") => (process.env[k] ?? d).toString().trim();

/** Numeric env var. Fails fast on garbage instead of silently becoming NaN (which would disable limit comparisons). */
function num(key, def, { min = -Infinity, max = Infinity, int = false } = {}) {
  const raw = env(key, String(def));
  const n = Number(raw);
  if (raw === "" || !Number.isFinite(n) || (int && !Number.isInteger(n)) || n < min || n > max)
    throw new Error(`Invalid ${key}="${raw}": expected ${int ? "an integer" : "a number"} between ${min} and ${max}.`);
  return n;
}

const DEV_SECRET = "dev-only-insecure-secret-change-me";
const PLACEHOLDER_SECRETS = new Set([DEV_SECRET, "change-me-to-a-long-random-string", "changeme", "secret", "password"]);
export const MIN_SECRET_LENGTH = 32;

/** Returns the encryption secret. In production a missing, placeholder or short secret is a hard error; outside production a dev default is used. */
function resolveSecret() {
  const s = env("APP_SECRET");
  const prod = process.env.NODE_ENV === "production";
  if (!prod) return s || DEV_SECRET;
  if (!s) throw new Error("APP_SECRET is required in production. Generate one with: openssl rand -base64 48");
  if (PLACEHOLDER_SECRETS.has(s.toLowerCase())) throw new Error("APP_SECRET is set to a known placeholder value. Generate a unique one with: openssl rand -base64 48");
  if (s.length < MIN_SECRET_LENGTH) throw new Error(`APP_SECRET must be at least ${MIN_SECRET_LENGTH} characters in production.`);
  return s;
}

export const config = {
  get isProd() { return process.env.NODE_ENV === "production"; },
  get appSecret() { return resolveSecret(); },
  /** Number of reverse proxies in front of the app whose X-Forwarded-* headers are trusted. 0 = trust none. */
  get trustedProxies() { return num("TRUSTED_PROXY_COUNT", 0, { min: 0, max: 10, int: true }); },
  get llm() {
    return {
      provider: env("LLM_PROVIDER", "openai").toLowerCase(),
      apiKey: env("LLM_API_KEY"),
      baseUrl: env("LLM_BASE_URL", "https://api.openai.com/v1").replace(/\/$/, ""),
      model: env("LLM_MODEL", "gpt-4o-mini"),
    };
  },
  get githubToken() { return env("GITHUB_TOKEN"); },
  get gnani() {
    return { apiKey: env("GNANI_API_KEY"), baseUrl: env("GNANI_BASE_URL", "https://api.vachana.ai").replace(/\/$/, ""), model: env("GNANI_MODEL", "timbre-v3.0") };
  },
  get elevenlabs() {
    return { apiKey: env("ELEVENLABS_API_KEY"), baseUrl: env("ELEVENLABS_BASE_URL", "https://api.elevenlabs.io").replace(/\/$/, ""), model: env("ELEVENLABS_MODEL", "eleven_multilingual_v2") };
  },
  /** Which provider is used when a request does not name one: gnani | elevenlabs | auto (first one with a key, else mock). */
  get voiceProvider() { const v = env("VOICE_PROVIDER", "auto").toLowerCase(); return ["gnani", "elevenlabs", "auto"].includes(v) ? v : "auto"; },
  get storage() {
    return {
      driver: env("STORAGE_DRIVER", "local"),
      dir: env("STORAGE_DIR", "./storage"),
      bucket: env("S3_BUCKET"), region: env("S3_REGION", "us-east-1"), endpoint: env("S3_ENDPOINT"),
      accessKeyId: env("S3_ACCESS_KEY_ID"), secretAccessKey: env("S3_SECRET_ACCESS_KEY"),
    };
  },
  get maxUploadBytes() { return num("MAX_UPLOAD_MB", 500, { min: 1, max: 10_000 }) * 1024 * 1024; },
  get maxConcurrentUploads() { return num("MAX_CONCURRENT_UPLOADS", 3, { min: 1, max: 50, int: true }); },
  get maxConcurrentRenders() { return num("MAX_CONCURRENT_RENDERS", 1, { min: 1, max: 16, int: true }); },
  get maxVideoSeconds() { return num("MAX_VIDEO_SECONDS", 900, { min: 10, max: 14_400 }); },
  get allowPrivateTargets() { return env("ALLOW_PRIVATE_TARGETS", "false").toLowerCase() === "true"; },
};

/** Validates the whole environment. Called at server start (instrumentation.js); throws a single readable error listing every problem. */
export function validateConfig() {
  const errors = [];
  const check = (fn) => { try { fn(); } catch (e) { errors.push(e.message); } };
  check(() => config.appSecret);
  check(() => config.trustedProxies);
  check(() => config.maxUploadBytes);
  check(() => config.maxConcurrentUploads);
  check(() => config.maxConcurrentRenders);
  check(() => config.maxVideoSeconds);
  check(() => { if (!env("DATABASE_URL")) throw new Error("DATABASE_URL is required."); });
  check(() => { if (!["local", "s3"].includes(config.storage.driver)) throw new Error(`STORAGE_DRIVER must be "local" or "s3" (got "${config.storage.driver}").`); });
  check(() => { if (config.storage.driver === "s3" && !config.storage.bucket) throw new Error("S3_BUCKET is required when STORAGE_DRIVER=s3."); });
  check(() => { if (config.isProd && config.allowPrivateTargets) throw new Error("ALLOW_PRIVATE_TARGETS=true disables SSRF protection and is not allowed in production."); });
  if (errors.length) throw new Error(`Invalid configuration:\n - ${errors.join("\n - ")}`);
}
