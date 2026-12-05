// Storage: local disk during development, S3-compatible object storage in production.
// Files are always materialised on local disk for processing (FFmpeg); with STORAGE_DRIVER=s3 every
// write is mirrored to the bucket and missing local files are restored from it on demand.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "../lib/config.js";
import { ApiError } from "../lib/errors.js";

export const storageRoot = () => path.resolve(config.storage.dir);

export function keyToPath(key) {
  if (typeof key !== "string" || !key || key.includes("\0") || path.isAbsolute(key)) throw new ApiError(400, "Invalid storage key");
  const full = path.resolve(storageRoot(), key);
  if (!full.startsWith(storageRoot() + path.sep)) throw new ApiError(400, "Invalid storage key");
  return full;
}
export const newKey = (projectId, kind, ext) =>
  `${projectId}/${kind}/${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${String(ext).replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin"}`;

let s3;
async function s3Client() {
  if (s3) return s3;
  const { S3Client } = await import("@aws-sdk/client-s3");
  const c = config.storage;
  s3 = new S3Client({
    region: c.region,
    ...(c.endpoint ? { endpoint: c.endpoint, forcePathStyle: true } : {}),
    ...(c.accessKeyId ? { credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey } } : {}),
  });
  return s3;
}
const s3Enabled = () => config.storage.driver === "s3" && config.storage.bucket;

async function mirrorUp(key, file, mime) {
  if (!s3Enabled()) return;
  const { PutObjectCommand } = await import("@aws-sdk/client-s3");
  await (await s3Client()).send(new PutObjectCommand({ Bucket: config.storage.bucket, Key: key, Body: fs.createReadStream(file), ContentType: mime }));
}

export async function saveBuffer(key, buf, mime = "application/octet-stream") {
  const p = keyToPath(key);
  await fsp.mkdir(path.dirname(p), { recursive: true });
  await fsp.writeFile(p, buf);
  await mirrorUp(key, p, mime);
  return p;
}
/** Register a file that an external tool already wrote at keyToPath(key). */
export async function registerFile(key, mime) {
  await mirrorUp(key, keyToPath(key), mime);
  return keyToPath(key);
}
export async function ensureLocal(key) {
  const p = keyToPath(key);
  if (fs.existsSync(p)) return p;
  if (!s3Enabled()) throw new ApiError(404, "File missing from storage", "file_missing");
  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const out = await (await s3Client()).send(new GetObjectCommand({ Bucket: config.storage.bucket, Key: key }));
  await fsp.mkdir(path.dirname(p), { recursive: true });
  await fsp.writeFile(p, Buffer.from(await out.Body.transformToByteArray()));
  return p;
}
export async function removeKey(key) {
  await fsp.rm(keyToPath(key), { force: true });
  if (s3Enabled()) {
    const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
    await (await s3Client()).send(new DeleteObjectCommand({ Bucket: config.storage.bucket, Key: key })).catch(() => {});
  }
}
export async function prepareKeyPath(key) {
  const p = keyToPath(key);
  await fsp.mkdir(path.dirname(p), { recursive: true });
  return p;
}
export async function workDir(name) {
  const d = path.join(storageRoot(), "_work", String(name).replace(/[^a-z0-9-]/gi, ""));
  await fsp.mkdir(d, { recursive: true });
  return d;
}
