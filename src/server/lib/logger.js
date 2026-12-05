// Structured (JSON-lines) logging. Never log secrets.
const SECRET_KEYS = /pass(word)?|token|secret|api[-_]?key|authorization|credential/i;
function scrub(obj, depth = 0) {
  if (obj == null || depth > 4) return obj;
  if (obj instanceof Error) return { name: obj.name, message: obj.message };
  if (Array.isArray(obj)) return obj.slice(0, 20).map((x) => scrub(x, depth + 1));
  if (typeof obj === "object") {
    const out = {};
    for (const [k, val] of Object.entries(obj)) out[k] = SECRET_KEYS.test(k) ? "[redacted]" : scrub(val, depth + 1);
    return out;
  }
  if (typeof obj === "string" && obj.length > 500) return obj.slice(0, 500) + "…";
  return obj;
}
/** Message plus the underlying cause (drizzle wraps driver errors, hiding e.g. ENOTFOUND or "relation does not exist"). */
export const errText = (e) => [e?.message, e?.cause && `cause: ${e.cause.code ? e.cause.code + " " : ""}${e.cause.message}`].filter(Boolean).join(" | ");
function emit(level, msg, ctx) {
  if (process.env.NODE_ENV === "test" && !process.env.LOG_IN_TESTS) return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...(ctx ? { ctx: scrub(ctx) } : {}) });
  (level === "error" ? console.error : console.log)(line);
}
export const log = {
  info: (m, c) => emit("info", m, c),
  warn: (m, c) => emit("warn", m, c),
  error: (m, c) => emit("error", m, c),
};
