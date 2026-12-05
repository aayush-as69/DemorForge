// Durable background job runner backed by PostgreSQL — no extra infrastructure required.
//
//  * Jobs live in the `jobs` table. Any number of app instances can run workers against the same database:
//    a job is claimed atomically with `FOR UPDATE SKIP LOCKED`, so two instances never run the same job.
//  * Each running job heartbeats. If an instance dies, its jobs stop heartbeating and any surviving instance's
//    reaper marks them failed ("worker lost") so the user can Retry — nothing hangs in "running" forever.
//  * Cancel works across instances: the owning worker sees `cancel_requested` on its next heartbeat.
//  * Concurrency limits (renders / other) apply per instance; run more instances to scale out.
import os from "node:os";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db, jobs } from "../../db/index.js";
import { config } from "./config.js";
import { log, errText } from "./logger.js";

const G = globalThis;
const state = G.__dfQueue || (G.__dfQueue = {
  handlers: new Map(), running: new Map(), timer: null, pumping: false,
  workerId: `${os.hostname()}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
});

export const HEARTBEAT_MS = 5_000;
export const STALE_AFTER_MS = 30_000;
const POLL_MS = 2_000;

export const workerId = () => state.workerId;
export function registerJobHandler(type, fn) { state.handlers.set(type, fn); }

const limitFor = (type) => (type === "render" ? config.maxConcurrentRenders : 2);
const activeOf = (type) => [...state.running.values()].filter((r) => r.type === type).length;

/** Atomically claims the oldest queued job of one of `types`. Safe to call concurrently from many workers. */
export async function claimNext(wid, types) {
  if (!types.length) return null;
  const typeList = sql.join(types.map((t) => sql`${t}`), sql`, `);
  const res = await db.execute(sql`
    UPDATE jobs SET status = 'running', worker_id = ${wid}, started_at = now(), heartbeat_at = now(), progress = 0
    WHERE id = (
      SELECT id FROM jobs WHERE status = 'queued' AND type IN (${typeList})
      ORDER BY created_at ASC FOR UPDATE SKIP LOCKED LIMIT 1
    )
    RETURNING id`);
  const id = res.rows?.[0]?.id;
  if (!id) return null;
  const [job] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  return job || null;
}

/** Marks running jobs whose worker stopped heartbeating as failed. Returns the number reaped. */
export async function reapStaleJobs(now = Date.now(), staleMs = STALE_AFTER_MS) {
  const cutoff = new Date(now - staleMs);
  const rows = await db.update(jobs)
    .set({ status: "failed", error: "The worker running this job stopped responding (server restart or crash). Use Retry.", finishedAt: new Date() })
    .where(and(eq(jobs.status, "running"), lt(jobs.heartbeatAt, cutoff)))
    .returning({ id: jobs.id });
  return rows.length;
}

export async function enqueueJob({ userId, projectId, type, label, params }) {
  if (!state.handlers.has(type)) throw new Error(`No handler for job type ${type}`);
  const [job] = await db.insert(jobs).values({ userId, projectId, type, label, params }).returning();
  startWorker();
  setImmediate(pump);
  return job;
}

/** Starts the polling loop once per process (idempotent). Called on enqueue and from server startup. */
export function startWorker() {
  if (state.timer) return;
  state.timer = setInterval(() => { pump(); }, POLL_MS);
  state.timer.unref?.();
  pump();
}

export function stopWorker() { if (state.timer) clearInterval(state.timer); state.timer = null; }

async function pump() {
  if (state.pumping) return;
  state.pumping = true;
  try {
    await reapStaleJobs().catch(() => {});
    for (;;) {
      const types = [...state.handlers.keys()].filter((t) => activeOf(t) < limitFor(t));
      const job = await claimNext(state.workerId, types);
      if (!job) break;
      run(job); // intentionally not awaited — runs concurrently, bounded by limitFor()
    }
  } catch (e) { log.error("queue_pump_failed", { error: errText(e) }); }
  finally { state.pumping = false; }
}

async function run(job) {
  const id = job.id;
  const ac = new AbortController();
  const entry = { type: job.type, ac, children: new Set() };
  state.running.set(id, entry);
  let logBuf = "", lastWrite = 0, lastProgress = -1;
  const flush = async (force) => {
    const now = Date.now();
    if (!force && now - lastWrite < 700) return;
    lastWrite = now;
    await db.update(jobs).set({ log: logBuf.slice(-6000), progress: Math.max(0, lastProgress) }).where(and(eq(jobs.id, id), eq(jobs.status, "running"))).catch(() => {});
  };
  // Heartbeat keeps the claim alive and picks up cross-instance cancel requests.
  const beat = setInterval(async () => {
    try {
      const [row] = await db.update(jobs).set({ heartbeatAt: new Date() }).where(and(eq(jobs.id, id), eq(jobs.status, "running"))).returning({ cancel: jobs.cancelRequested });
      if (row?.cancel) abort(entry);
    } catch { /* transient DB error: the next beat retries */ }
  }, HEARTBEAT_MS);
  beat.unref?.();
  const ctx = {
    job, signal: ac.signal,
    onChild: (c) => { entry.children.add(c); c.on("close", () => entry.children.delete(c)); },
    log: (m) => { logBuf += `[${new Date().toISOString().slice(11, 19)}] ${m}\n`; flush(false); },
    progress: (p) => { lastProgress = Math.min(99, Math.max(0, Math.round(p))); flush(false); },
  };
  try {
    if (job.cancelRequested) throw Object.assign(new Error("Cancelled"), { cancelled: true });
    const result = await state.handlers.get(job.type)(job.params, ctx);
    if (ac.signal.aborted) throw Object.assign(new Error("Cancelled"), { cancelled: true });
    await db.update(jobs).set({ status: "completed", progress: 100, resultAssetId: result?.assetId ?? null, log: logBuf.slice(-6000), finishedAt: new Date() }).where(and(eq(jobs.id, id), eq(jobs.status, "running")));
  } catch (e) {
    const cancelled = e.cancelled || ac.signal.aborted;
    if (!cancelled) log.error("job_failed", { id, type: job.type, error: e.message });
    await db.update(jobs).set({ status: cancelled ? "cancelled" : "failed", error: cancelled ? "Cancelled by user" : String(e.message).slice(0, 1500), log: logBuf.slice(-6000), finishedAt: new Date() }).where(and(eq(jobs.id, id), eq(jobs.status, "running")));
  } finally {
    clearInterval(beat);
    state.running.delete(id);
    setImmediate(pump);
  }
}

function abort(entry) { entry.ac.abort(); for (const c of entry.children) c.kill("SIGKILL"); }

export async function cancelJob(id) {
  const entry = state.running.get(id);
  if (entry) { abort(entry); return true; }
  // Queued: cancel directly. Running on another instance: flag it; that worker aborts on its next heartbeat.
  const queued = await db.update(jobs).set({ status: "cancelled", error: "Cancelled by user", finishedAt: new Date() }).where(and(eq(jobs.id, id), eq(jobs.status, "queued"))).returning({ id: jobs.id });
  if (queued.length) return true;
  const flagged = await db.update(jobs).set({ cancelRequested: true }).where(and(eq(jobs.id, id), inArray(jobs.status, ["running"]))).returning({ id: jobs.id });
  return flagged.length > 0;
}

export async function retryJob(job) {
  return enqueueJob({ userId: job.userId, projectId: job.projectId, type: job.type, label: job.label, params: job.params });
}
