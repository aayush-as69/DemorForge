// Central, lazy configuration. Secrets are read from the environment only and never sent to the browser.
const env = (k, d = "") => (process.env[k] ?? d).toString().trim();
export const config = {
  get isProd() { return process.env.NODE_ENV === "production"; },
  get appSecret() { return env("APP_SECRET", "dev-only-insecure-secret-change-me"); },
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
  get storage() {
    return {
      driver: env("STORAGE_DRIVER", "local"),
      dir: env("STORAGE_DIR", "./storage"),
      bucket: env("S3_BUCKET"), region: env("S3_REGION", "us-east-1"), endpoint: env("S3_ENDPOINT"),
      accessKeyId: env("S3_ACCESS_KEY_ID"), secretAccessKey: env("S3_SECRET_ACCESS_KEY"),
    };
  },
  get maxUploadBytes() { return Math.max(1, Number(env("MAX_UPLOAD_MB", "500"))) * 1024 * 1024; },
  get maxConcurrentRenders() { return Math.max(1, Number(env("MAX_CONCURRENT_RENDERS", "1"))); },
  get maxVideoSeconds() { return Math.max(10, Number(env("MAX_VIDEO_SECONDS", "900"))); },
  get allowPrivateTargets() { return env("ALLOW_PRIVATE_TARGETS", "false") === "true"; },
};
