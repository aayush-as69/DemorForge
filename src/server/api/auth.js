import { eq, sql } from "drizzle-orm";
import { db, users } from "../../db/index.js";
import { r, ApiError } from "../lib/http.js";
import { v, parse } from "../lib/validate.js";
import { rateLimit } from "../lib/ratelimit.js";
import { hashPassword, verifyPassword, createSession, cookieString, clearCookie, destroySession } from "../lib/auth.js";

const creds = { email: v.str({ max: 200, pattern: /^[^@\s]+@[^@\s]+\.[^@\s]+$/ }), password: v.str({ min: 8, max: 200, trim: false }) };

export const authRoutes = [
  r("POST", "/auth/register", async (c) => {
    const b = parse({ ...creds, name: v.str({ max: 100, optional: true }) }, await c.json());
    const email = b.email.toLowerCase();
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (exists) throw new ApiError(409, "An account with this email already exists", "email_taken");
    const [u] = await db.insert(users).values({ email, name: b.name || email.split("@")[0], passwordHash: await hashPassword(b.password) }).returning();
    const s = await createSession(u.id);
    c.setCookie(cookieString(s.token, s.expiresAt, c.req));
    return { user: { id: u.id, email: u.email, name: u.name } };
  }, { public: true, limit: ["register", 8, 60_000] }),
  r("POST", "/auth/login", async (c) => {
    const b = parse(creds, await c.json());
    rateLimit(`login-acct:${b.email.toLowerCase()}`, 10, 15 * 60_000); // per-account throttle, independent of (spoofable) client IP
    const [u] = await db.select().from(users).where(eq(users.email, b.email.toLowerCase())).limit(1);
    const ok = u ? await verifyPassword(b.password, u.passwordHash) : (await verifyPassword(b.password, "scrypt$00$00"), false);
    if (!ok) throw new ApiError(401, "Invalid email or password", "invalid_credentials");
    const s = await createSession(u.id);
    c.setCookie(cookieString(s.token, s.expiresAt, c.req));
    return { user: { id: u.id, email: u.email, name: u.name } };
  }, { public: true, limit: ["login", 10, 60_000] }),
  r("POST", "/auth/logout", async (c) => { await destroySession(c.req); c.setCookie(clearCookie()); return { ok: true }; }, { public: true }),
  // Liveness + DB reachability for load balancers / Docker. Public, no data returned.
  r("GET", "/health", async () => { await db.execute(sql`select 1`); return { ok: true }; }, { public: true }),
  r("GET", "/auth/me", async (c) => ({ user: c.user })),
];
