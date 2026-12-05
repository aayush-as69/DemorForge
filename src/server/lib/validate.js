// Small Pydantic-style validation layer. Each rule returns the cleaned value or throws a message string.
import { ApiError } from "./errors.js";

const wrap = (fn, opts = {}) => ({ fn, optional: !!opts.optional, def: opts.default });
export const v = {
  str: (o = {}) => wrap((x) => {
    if (typeof x !== "string") throw "must be a string";
    const s = o.trim === false ? x : x.trim();
    if ((o.min ?? 0) > s.length) throw `must be at least ${o.min} characters`;
    if (s.length > (o.max ?? 5000)) throw `must be at most ${o.max ?? 5000} characters`;
    if (o.pattern && !o.pattern.test(s)) throw "has an invalid format";
    return s;
  }, o),
  num: (o = {}) => wrap((x) => {
    const n = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
    if (typeof n !== "number" || !Number.isFinite(n)) throw "must be a number";
    if (o.min != null && n < o.min) throw `must be >= ${o.min}`;
    if (o.max != null && n > o.max) throw `must be <= ${o.max}`;
    return o.int ? Math.round(n) : n;
  }, o),
  bool: (o = {}) => wrap((x) => { if (typeof x !== "boolean") throw "must be a boolean"; return x; }, o),
  oneOf: (list, o = {}) => wrap((x) => { if (!list.includes(x)) throw `must be one of: ${list.join(", ")}`; return x; }, o),
  arr: (o = {}) => wrap((x) => { if (!Array.isArray(x)) throw "must be an array"; if (x.length > (o.max ?? 200)) throw `too many items (max ${o.max ?? 200})`; return x; }, o),
  obj: (o = {}) => wrap((x) => { if (x === null || typeof x !== "object" || Array.isArray(x)) throw "must be an object"; return x; }, o),
  any: (o = {}) => wrap((x) => x, o),
  uuid: (o = {}) => wrap((x) => { if (typeof x !== "string" || !/^[0-9a-f-]{36}$/i.test(x)) throw "must be a UUID"; return x; }, o),
  url: (o = {}) => wrap((x) => {
    if (typeof x !== "string") throw "must be a string";
    let u; try { u = new URL(x.trim()); } catch { throw "must be a valid URL"; }
    if (!["http:", "https:"].includes(u.protocol)) throw "must be an http(s) URL";
    return u.toString();
  }, o),
};

export function parse(shape, data) {
  const src = data && typeof data === "object" ? data : {};
  const out = {}; const errors = {};
  for (const [key, rule] of Object.entries(shape)) {
    const val = src[key];
    if (val === undefined || val === null || val === "") {
      if (rule.def !== undefined) out[key] = typeof rule.def === "function" ? rule.def() : rule.def;
      else if (!rule.optional) errors[key] = "is required";
      continue;
    }
    try { out[key] = rule.fn(val); } catch (e) { if (typeof e === "string") errors[key] = e; else throw e; }
  }
  if (Object.keys(errors).length) throw new ApiError(422, "Validation failed: " + Object.entries(errors).map(([k, m]) => `${k} ${m}`).join("; "), "validation_error", errors);
  return out;
}
