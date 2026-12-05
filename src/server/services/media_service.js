// Media helpers: FFmpeg/FFprobe execution (argument arrays only, never a shell), upload sniffing, probing.
import { spawn } from "node:child_process";
import ffmpegStatic from "ffmpeg-static";
import ffprobeInstaller from "@ffprobe-installer/ffprobe";
import { ApiError } from "../lib/errors.js";

export const FFMPEG = process.env.FFMPEG_PATH || ffmpegStatic;
export const FFPROBE = process.env.FFPROBE_PATH || ffprobeInstaller.path;

export const UPLOAD_KINDS = {
  screenshot: "image", image: "image", logo: "image", background: "image", mockup: "image", diagram: "image", overlay: "image",
  recording: "video", audio: "audio", music: "audio",
};

/** Detect real file type from magic bytes (the client-supplied mime type is not trusted). */
export function sniffMime(b) {
  if (!b || b.length < 12) return null;
  const hex = b.subarray(0, 12).toString("hex");
  if (hex.startsWith("89504e47")) return "image/png";
  if (hex.startsWith("ffd8ff")) return "image/jpeg";
  if (b.subarray(0, 4).toString() === "GIF8") return "image/gif";
  if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WAVE") return "audio/wav";
  if (b.subarray(4, 8).toString() === "ftyp") return b.subarray(8, 12).toString().startsWith("M4A") ? "audio/mp4" : "video/mp4";
  if (hex.startsWith("1a45dfa3")) return "video/webm";
  if (b.subarray(0, 3).toString() === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  if (b.subarray(0, 4).toString() === "OggS") return "audio/ogg";
  return null;
}
export const extForMime = (m) => ({ "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "audio/wav": "wav", "video/mp4": "mp4", "video/webm": "webm", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/mp4": "m4a" }[m] || "bin");

export function validateUpload({ kind, buf, size }) {
  const family = UPLOAD_KINDS[kind];
  if (!family) throw new ApiError(422, `Unsupported asset kind "${kind}"`, "validation_error");
  const mime = sniffMime(buf);
  if (!mime) throw new ApiError(415, "Unrecognised or unsupported file type", "unsupported_media");
  if (!mime.startsWith(family))
    throw new ApiError(415, `A ${family} file is required for "${kind}" (got ${mime})`, "unsupported_media");
  if (!size) throw new ApiError(422, "File is empty", "validation_error");
  return mime;
}
export const safeName = (n) => String(n || "upload").replace(/[^\w.\- ]+/g, "_").slice(0, 120);

export function run(bin, args, { signal, onStdoutLine, onChild, timeoutMs = 15 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args.map(String), { stdio: ["ignore", "pipe", "pipe"] });
    onChild?.(child);
    let out = "", err = "", buf = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Process timed out")); }, timeoutMs);
    const onAbort = () => { child.kill("SIGKILL"); };
    signal?.addEventListener("abort", onAbort);
    child.stdout.on("data", (d) => {
      out += d; if (out.length > 2_000_000) out = out.slice(-1_000_000);
      if (onStdoutLine) { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { onStdoutLine(buf.slice(0, i)); buf = buf.slice(i + 1); } }
    });
    child.stderr.on("data", (d) => { err += d; if (err.length > 200_000) err = err.slice(-100_000); });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer); signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) return reject(Object.assign(new Error("Cancelled"), { cancelled: true }));
      if (code === 0) resolve({ stdout: out, stderr: err });
      else reject(Object.assign(new Error(`ffmpeg exited with code ${code}: ${err.split("\n").slice(-6).join(" ").slice(0, 600)}`), { code }));
    });
  });
}

/** Run ffmpeg with machine-readable progress. onProgress receives seconds of output produced. */
export function runFfmpeg(args, { signal, onProgress, onChild, timeoutMs } = {}) {
  return run(FFMPEG, ["-hide_banner", "-nostdin", "-y", "-progress", "pipe:1", "-nostats", "-threads", "2", ...args], {
    signal, onChild, timeoutMs,
    onStdoutLine: (line) => { const m = line.match(/^out_time_us=(\d+)/); if (m && onProgress) onProgress(Number(m[1]) / 1e6); },
  });
}

export async function probe(file) {
  const { stdout } = await run(FFPROBE, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file], { timeoutMs: 60_000 });
  const j = JSON.parse(stdout);
  const v = j.streams?.find((s) => s.codec_type === "video");
  const a = j.streams?.find((s) => s.codec_type === "audio");
  let duration = Number(j.format?.duration);
  if (!Number.isFinite(duration)) duration = Number(v?.duration ?? a?.duration);
  return { duration: Number.isFinite(duration) ? duration : null, width: v?.width ?? null, height: v?.height ?? null, hasVideo: !!v, hasAudio: !!a, format: j.format?.format_name };
}

export async function transcodeToMp4(input, output, { signal } = {}) {
  await runFfmpeg(["-i", input, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-r", "30", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", output], { signal, timeoutMs: 10 * 60_000 });
}
export async function videoFrameToPng(input, output, atSec = 0.5) {
  await runFfmpeg(["-ss", Math.max(0, atSec), "-i", input, "-frames:v", "1", output], { timeoutMs: 60_000 });
}

/** Parse the duration from a WAV buffer (PCM) without external tools. */
export function wavDuration(buf) {
  if (buf.length < 44 || buf.subarray(0, 4).toString() !== "RIFF") return null;
  let off = 12, byteRate = 0, dataLen = 0;
  while (off + 8 <= buf.length) {
    const id = buf.subarray(off, off + 4).toString(); let size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") byteRate = buf.readUInt32LE(off + 16);
    if (id === "data") { if (size === 0xffffffff || off + 8 + size > buf.length) size = buf.length - off - 8; dataLen = size; break; }
    off += 8 + size + (size % 2);
  }
  return byteRate && dataLen ? dataLen / byteRate : null;
}
