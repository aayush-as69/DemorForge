import test from "node:test";
import assert from "node:assert/strict";
import "./helpers.js";
import { db, jobs, users } from "../src/db/index.js";
import { eq, inArray } from "drizzle-orm";
import { claimNext, reapStaleJobs, cancelJob, workerId, STALE_AFTER_MS } from "../src/server/lib/jobs.js";

const TYPE = "queue-test"; // no handler registered, so the live worker never touches these rows
let userId; const made = [];

async function mk(extra = {}) {
  const [j] = await db.insert(jobs).values({ userId, type: TYPE, label: "t", params: {}, ...extra }).returning();
  made.push(j.id); return j;
}

test("queue setup", async () => {
  const [u] = await db.insert(users).values({ email: `queue${Date.now()}@test.dev`, passwordHash: "x", name: "Q" }).returning();
  userId = u.id;
});

test("concurrent workers never claim the same job (SKIP LOCKED)", async () => {
  for (let i = 0; i < 12; i++) await mk();
  const workers = Array.from({ length: 4 }, (_, i) => `w${i}`);
  const claimed = await Promise.all(Array.from({ length: 16 }, (_, i) => claimNext(workers[i % 4], [TYPE])));
  const ids = claimed.filter(Boolean).map((j) => j.id);
  assert.equal(ids.length, 12, "all 12 jobs claimed, extra claims get null");
  assert.equal(new Set(ids).size, 12, "no job claimed twice");
  for (const j of claimed.filter(Boolean)) { assert.equal(j.status, "running"); assert.ok(j.heartbeatAt); assert.match(j.workerId, /^w\d$/); }
});

test("jobs are claimed oldest-first and only for requested types", async () => {
  await db.update(jobs).set({ status: "completed" }).where(inArray(jobs.id, made));
  const a = await mk(); await new Promise((r) => setTimeout(r, 15)); const b = await mk();
  assert.equal(await claimNext("w", ["some-other-type"]), null);
  assert.equal(await claimNext("w", []), null);
  assert.equal((await claimNext("w", [TYPE])).id, a.id);
  assert.equal((await claimNext("w", [TYPE])).id, b.id);
});

test("jobs from a dead worker are reaped; live and recent ones are not", async () => {
  const now = Date.now();
  const dead = await mk({ status: "running", workerId: "dead", heartbeatAt: new Date(now - STALE_AFTER_MS - 5000) });
  const alive = await mk({ status: "running", workerId: "alive", heartbeatAt: new Date(now - 1000) });
  const queued = await mk();
  await reapStaleJobs();
  const get = async (id) => (await db.select().from(jobs).where(eq(jobs.id, id)))[0];
  assert.equal((await get(dead.id)).status, "failed"); assert.match((await get(dead.id)).error, /Retry/);
  assert.equal((await get(alive.id)).status, "running");
  assert.equal((await get(queued.id)).status, "queued");
});

test("cancel: queued jobs cancel immediately, jobs on another instance are flagged for their worker", async () => {
  const q = await mk();
  assert.equal(await cancelJob(q.id), true);
  assert.equal((await db.select().from(jobs).where(eq(jobs.id, q.id)))[0].status, "cancelled");
  const remote = await mk({ status: "running", workerId: "someone-else", heartbeatAt: new Date() });
  assert.equal(await cancelJob(remote.id), true);
  const row = (await db.select().from(jobs).where(eq(jobs.id, remote.id)))[0];
  assert.equal(row.status, "running"); assert.equal(row.cancelRequested, true);
  assert.equal(await cancelJob(q.id), false, "already finished");
  assert.ok(workerId());
});

test("queue cleanup", async () => { await db.delete(users).where(eq(users.id, userId)); });
