// In-process background job runner with DB-persisted state, real progress, cancel and retry.
import { and, eq, inArray } from "drizzle-orm";
import { db, jobs } from "../../db/index.js";
import { config } from "./config.js";
import { log } from "./logger.js";

const G = globalThis;
const state = G.__dfJobs || (G.__dfJobs = { handlers: new Map(), queue: [], running: new Map(), booted: false });

export function registerJobHandler(type, fn) { state.handlers.set(type, fn); }

async function bootOnce() {
  if (state.booted) return;
  state.booted = true;
  // Jobs that were running when the server stopped cannot continue; report that honestly.
  await db.update(jobs).set({ status: "failed", error: "Interrupted by a server restart. Use Retry.", finishedAt: new Date() })
    .where(inArray(jobs.status, ["queued", "running"]));
}

export async function enqueueJob({ userId, projectId, type, label, params }) {
  await bootOnce();
  if (!state.handlers.has(type)) throw new Error(`No handler for job type ${type}`);
  const [job] = await db.insert(jobs).values({ userId, projectId, type, label, params }).returning();
  state.queue.push(job.id);
  setImmediate(pump);
  return job;
}

const limitFor = (type) => (type === "render" ? config.maxConcurrentRenders : 2);

function pump() {
  for (const id of [...state.queue]) {
    run(id);
  }
}

async function run(id) {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  if (!job || job.status !== "queued") { state.queue = state.queue.filter((x) => x !== id); return; }
  const active = [...state.running.values()].filter((r) => r.type === job.type).length;
  if (active >= limitFor(job.type)) return; // stays queued
  state.queue = state.queue.filter((x) => x !== id);
  const ac = new AbortController();
  const entry = { type: job.type, ac, children: new Set() };
  state.running.set(id, entry);
  await db.update(jobs).set({ status: "running", startedAt: new Date(), progress: 0 }).where(eq(jobs.id, id));
  let logBuf = "", lastWrite = 0, lastProgress = -1;
  const flush = async (force) => {
    const now = Date.now();
    if (!force && now - lastWrite < 700) return;
    lastWrite = now;
    await db.update(jobs).set({ log: logBuf.slice(-6000), progress: Math.max(0, lastProgress) }).where(and(eq(jobs.id, id), eq(jobs.status, "running"))).catch(() => {});
  };
  const ctx = {
    job, signal: ac.signal,
    onChild: (c) => { entry.children.add(c); c.on("close", () => entry.children.delete(c)); },
    log: (m) => { logBuf += `[${new Date().toISOString().slice(11, 19)}] ${m}\n`; flush(false); },
    progress: (p) => { lastProgress = Math.min(99, Math.max(0, Math.round(p))); flush(false); },
  };
  try {
    const result = await state.handlers.get(job.type)(job.params, ctx);
    if (ac.signal.aborted) throw Object.assign(new Error("Cancelled"), { cancelled: true });
    await db.update(jobs).set({ status: "completed", progress: 100, resultAssetId: result?.assetId ?? null, log: logBuf.slice(-6000), finishedAt: new Date() }).where(eq(jobs.id, id));
  } catch (e) {
    const cancelled = e.cancelled || ac.signal.aborted;
    if (!cancelled) log.error("job_failed", { id, type: job.type, error: e.message });
    await db.update(jobs).set({ status: cancelled ? "cancelled" : "failed", error: cancelled ? "Cancelled by user" : String(e.message).slice(0, 1500), log: logBuf.slice(-6000), finishedAt: new Date() }).where(eq(jobs.id, id));
  } finally {
    state.running.delete(id);
    setImmediate(pump);
  }
}

export async function cancelJob(id) {
  const entry = state.running.get(id);
  if (entry) { entry.ac.abort(); for (const c of entry.children) c.kill("SIGKILL"); return true; }
  state.queue = state.queue.filter((x) => x !== id);
  const res = await db.update(jobs).set({ status: "cancelled", error: "Cancelled by user", finishedAt: new Date() }).where(and(eq(jobs.id, id), inArray(jobs.status, ["queued", "running"]))).returning({ id: jobs.id });
  return res.length > 0;
}

export async function retryJob(job) {
  return enqueueJob({ userId: job.userId, projectId: job.projectId, type: job.type, label: job.label, params: job.params });
}
