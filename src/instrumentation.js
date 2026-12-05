// Runs once when the Next.js server starts. Fails fast on unsafe or invalid configuration
// (missing/placeholder APP_SECRET in production, garbage numeric limits, ALLOW_PRIVATE_TARGETS in production, ...).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  await (await import("./instrumentation-node.js")).start();
}
