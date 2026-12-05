import { and, eq, inArray } from "drizzle-orm";
import { db, assets, activity } from "../../db/index.js";
import { ensureLocal } from "../services/storage_service.js";

export const publicAsset = (a) => ({ id: a.id, projectId: a.projectId, kind: a.kind, name: a.name, mime: a.mime, size: a.size, durationSec: a.durationSec, width: a.width, height: a.height, hasAudio: a.hasAudio, sceneId: a.sceneId, meta: a.meta, createdAt: a.createdAt, url: `/api/assets/${a.id}/file` });
export const logActivity = (projectId, userId, type, message) => db.insert(activity).values({ projectId, userId, type, message: String(message).slice(0, 300) }).catch(() => {});

/** Load assets (scoped to the project) referenced by id and materialise them locally for FFmpeg. */
export async function loadAssetsForRender(projectId, ids) {
  const uniq = [...new Set(ids.filter(Boolean))];
  const map = new Map();
  if (!uniq.length) return map;
  const rows = await db.select().from(assets).where(and(eq(assets.projectId, projectId), inArray(assets.id, uniq)));
  for (const a of rows) {
    try {
      map.set(a.id, { path: await ensureLocal(a.storageKey), kind: a.mime.startsWith("image") ? "image" : a.mime.startsWith("video") ? "video" : "audio", width: a.width, height: a.height, duration: a.durationSec, hasAudio: a.hasAudio });
    } catch { /* missing file: renderer reports a warning */ }
  }
  return map;
}
export const timelineAssetIds = (tl) => [
  ...(tl.scenes || []).flatMap((s) => [s.visual?.assetId, s.voice?.assetId]), tl.audio?.music?.assetId, tl.branding?.logoAssetId,
];
