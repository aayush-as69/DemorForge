import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { run, FFMPEG } from "../src/server/services/media_service.js";

process.env.STORAGE_DIR ||= fs.mkdtempSync(path.join(os.tmpdir(), "df-storage-"));
export const tmp = (n) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "df-")), n);

export async function makePng(file, w = 960, h = 540, color = "0x3366cc") {
  await run(FFMPEG, ["-y", "-f", "lavfi", "-i", `color=c=${color}:s=${w}x${h}`, "-vf", "drawbox=x=100:y=100:w=300:h=120:color=white:t=fill", "-frames:v", "1", file]);
  return file;
}
export async function makeClip(file, secs = 3) {
  await run(FFMPEG, ["-y", "-f", "lavfi", "-i", `testsrc=s=640x360:r=30:d=${secs}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
  return file;
}
export const jsonReq = (method, url, body, cookie) => new Request(`http://localhost${url}`, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
