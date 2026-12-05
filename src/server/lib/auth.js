import crypto from "node:crypto";
import { promisify } from "node:util";
import { eq, and, gt, lt } from "drizzle-orm";
import { db, users, sessions } from "../../db/index.js";
import { sha256 } from "./crypto.js";
import { config } from "./config.js";

const scrypt = promisify(crypto.scrypt);
export const COOKIE = "df_session";
const SESSION_DAYS = 14;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}
export async function verifyPassword(password, stored) {
  const [alg, saltHex, keyHex] = String(stored).split("$");
  if (alg !== "scrypt" || !saltHex || !keyHex) return false;
  const key = await scrypt(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(keyHex, "hex");
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

export async function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(sessions).values({ id: sha256(token), userId, expiresAt });
  return { token, expiresAt };
}

export function cookieString(token, expiresAt, req) {
  const proto = (config.trustedProxies > 0 && req.headers.get("x-forwarded-proto")) || new URL(req.url).protocol.replace(":", "");
  const secure = proto === "https";
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure ? "; Secure" : ""}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

export function readCookie(req, name = COOKIE) {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return null;
}

export async function getSessionUser(req) {
  const token = readCookie(req);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const rows = await db
    .select({ id: users.id, email: users.email, name: users.name })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, sha256(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return rows[0] || null;
}

export async function destroySession(req) {
  const token = readCookie(req);
  if (token) await db.delete(sessions).where(eq(sessions.id, sha256(token)));
}

/** Deletes expired sessions; returns how many were removed. */
export async function purgeExpiredSessions() {
  const rows = await db.delete(sessions).where(lt(sessions.expiresAt, new Date())).returning({ id: sessions.id });
  return rows.length;
}
