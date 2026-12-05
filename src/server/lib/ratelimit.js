import { ApiError } from "./errors.js";
// In-memory sliding-window limiter (single-process). Swap for Redis if you scale horizontally.
const buckets = globalThis.__dfBuckets || (globalThis.__dfBuckets = new Map());
export function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const arr = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) {
    buckets.set(key, arr);
    const retry = Math.ceil((windowMs - (now - arr[0])) / 1000);
    throw new ApiError(429, `Rate limit exceeded. Retry in ${retry}s.`, "rate_limited");
  }
  arr.push(now);
  buckets.set(key, arr);
  if (buckets.size > 5000) for (const [k, a] of buckets) if (!a.length || now - a[a.length - 1] > windowMs) buckets.delete(k);
}
