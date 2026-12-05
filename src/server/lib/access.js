// Ownership checks: every project-scoped resource must belong to the authenticated user.
import { and, eq } from "drizzle-orm";
import { db, projects, assets, scripts, drafts, versions, jobs, walkthroughs } from "../../db/index.js";
import { notFound } from "./errors.js";

export async function ownedProject(user, id) {
  if (!/^[0-9a-f-]{36}$/i.test(id || "")) throw notFound("Project");
  const [p] = await db.select().from(projects).where(and(eq(projects.id, id), eq(projects.userId, user.id))).limit(1);
  if (!p) throw notFound("Project");
  return p;
}
async function viaProject(user, table, id, label) {
  if (!/^[0-9a-f-]{36}$/i.test(id || "")) throw notFound(label);
  const [row] = await db.select().from(table).where(eq(table.id, id)).limit(1);
  if (!row) throw notFound(label);
  await ownedProject(user, row.projectId).catch(() => { throw notFound(label); });
  return row;
}
export const ownedAsset = (u, id) => viaProject(u, assets, id, "Asset");
export const ownedScript = (u, id) => viaProject(u, scripts, id, "Script");
export const ownedDraft = (u, id) => viaProject(u, drafts, id, "Draft");
export const ownedVersion = (u, id) => viaProject(u, versions, id, "Version");
export const ownedWalkthrough = (u, id) => viaProject(u, walkthroughs, id, "Walkthrough");
export async function ownedJob(user, id) {
  if (!/^[0-9a-f-]{36}$/i.test(id || "")) throw notFound("Job");
  const [j] = await db.select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.userId, user.id))).limit(1);
  if (!j) throw notFound("Job");
  return j;
}
