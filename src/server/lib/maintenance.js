// Periodic housekeeping, started once per server process from instrumentation.js.
import fs from "node:fs";
import path from "node:path";
import { purgeExpiredSessions } from "./auth.js";
import { storageRoot } from "../services/storage_service.js";
import { log, errText } from "./logger.js";

const HOUR = 3_600_000;
const STALE_WORKDIR_MS = 24 * HOUR;

/** Removes scratch directories left behind by crashed or killed jobs (never touches anything younger than 24h). */
export function sweepStaleWorkDirs(now = Date.now()) {
  const root = path.join(storageRoot(), "_work");
  let removed = 0;
  if (!fs.existsSync(root)) return removed;
  for (const name of fs.readdirSync(root)) {
    const full = path.join(root, name);
    try {
      if (now - fs.statSync(full).mtimeMs > STALE_WORKDIR_MS) { fs.rmSync(full, { recursive: true, force: true }); removed++; }
    } catch { /* raced with another cleanup */ }
  }
  return removed;
}

export async function runMaintenance() {
  try {
    const sessions = await purgeExpiredSessions();
    const workDirs = sweepStaleWorkDirs();
    if (sessions || workDirs) log.info("maintenance", { expiredSessionsRemoved: sessions, staleWorkDirsRemoved: workDirs });
  } catch (e) { log.error("maintenance_failed", { error: errText(e) }); }
}

export function startMaintenance() {
  const g = globalThis;
  if (g.__dfMaintenance) return;
  runMaintenance();
  g.__dfMaintenance = setInterval(runMaintenance, HOUR);
  g.__dfMaintenance.unref?.();
}
