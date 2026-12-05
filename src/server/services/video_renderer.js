// FFmpeg video renderer. Timeline -> per-scene H.264/AAC segments (visual, camera motion, highlights,
// text + captions via libass, voiceover) -> concat (+ background music) -> verified MP4.
// All FFmpeg invocations use argument arrays (no shell); every value that reaches a filter is numeric or validated.
import fs from "node:fs/promises";
import path from "node:path";
import { runFfmpeg, probe } from "./media_service.js";
import { getTemplate, FONTS } from "./templates.js";
import { config } from "../lib/config.js";
import { ApiError } from "../lib/errors.js";

export const RESOLUTIONS = { "1920x1080": [1920, 1080], "1280x720": [1280, 720], "1080x1920": [1080, 1920], "1080x1080": [1080, 1080] };
const FONTS_DIR = path.resolve(process.cwd(), "assets/fonts");
const FPS = 30;
const hexRe = /^#[0-9a-f]{6}$/i;
const num = (x, d = 0) => (Number.isFinite(Number(x)) ? Number(x) : d);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const r2 = (x) => Math.round(x * 100) / 100;
const hex = (c, d = "#ffffff") => (hexRe.test(c || "") ? c : d).slice(1);
const ffColor = (c, alpha) => `0x${hex(c)}${alpha != null ? `@${alpha}` : ""}`;
const assColor = (c, a = 0) => { const h = hex(c); return `&H${a.toString(16).padStart(2, "0")}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase().replace("&H", "&H"); };
const esc = (t) => String(t ?? "").replace(/[{}\\]/g, "").replace(/\r?\n/g, "\\N");
const assTime = (s) => { const cs = Math.round(Math.max(0, s) * 100); return `${Math.floor(cs / 360000)}:${String(Math.floor((cs % 360000) / 6000)).padStart(2, "0")}:${String(Math.floor((cs % 6000) / 100)).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`; };
const filterPath = (p) => `'${p.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'")}'`;

/* ---------------------------------------------------------------- ASS --- */
export function buildAss({ W, H, styles, events }) {
  const fmt = "Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding";
  const st = Object.entries(styles).map(([name, s]) => {
    const font = FONTS.includes(s.font) ? s.font : "DejaVu Sans";
    const box = !!s.box;
    return `Style: ${name},${font},${Math.round(s.size)},${assColor(s.color)},${assColor(s.color)},${assColor(box ? s.boxColor || "#000000" : "#000000", box ? 90 : 40)},${assColor(s.boxColor || "#000000", box ? 90 : 128)},${s.bold ? -1 : 0},0,0,0,100,100,0,0,${box ? 3 : 1},${box ? 10 : Math.max(2, Math.round(s.size / 16))},${box ? 0 : 1},${s.align || 2},${Math.round(W * 0.06)},${Math.round(W * 0.06)},${Math.round(s.marginV ?? H * 0.07)},1`;
  });
  const ev = events.map((e) => `Dialogue: ${e.layer || 0},${assTime(e.start)},${assTime(e.end)},${e.style},,0,0,0,,${e.text}`);
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: ${fmt}\n${st.join("\n")}\n\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n${ev.join("\n")}\n`;
}

function highlightWords(text, words, color) {
  let out = esc(text);
  for (const w of (words || []).slice(0, 20)) {
    const word = String(w).trim().replace(/[^\p{L}\p{N}'-]/gu, "");
    if (!word) continue;
    out = out.replace(new RegExp(`(^|[^\\p{L}\\p{N}])(${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\p{L}\\p{N}])`, "giu"), `$1{\\c${assColor(color)}\\b1}$2{\\r}`);
  }
  return out;
}

/* ------------------------------------------------------------- planning --- */
export function mapRect(r, geom, W, H) {
  const x = geom.ox + clamp(num(r.x), 0, 1) * geom.iw, y = geom.oy + clamp(num(r.y), 0, 1) * geom.ih;
  const w = clamp(num(r.w, 0.2), 0.01, 1) * geom.iw, h = clamp(num(r.h, 0.1), 0.01, 1) * geom.ih;
  const x0 = clamp(x, 0, W - 2), y0 = clamp(y, 0, H - 2);
  return { x: Math.round(x0), y: Math.round(y0), w: Math.round(clamp(x + w, x0 + 2, W) - x0), h: Math.round(clamp(y + h, y0 + 2, H) - y0) };
}

export function layoutGeometry(asset, fit, W, H) {
  const sw = asset?.width || W, sh = asset?.height || H;
  const s = fit === "cover" ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  const iw = sw * s, ih = sh * s;
  const matching = Math.abs(sw / sh / (W / H) - 1) < 0.02;
  return { iw: matching && fit !== "cover" ? W : iw, ih: matching && fit !== "cover" ? H : ih, ox: (W - (matching && fit !== "cover" ? W : iw)) / 2, oy: (H - (matching && fit !== "cover" ? H : ih)) / 2, matching, sw, sh };
}

export function buildPlan(timeline, resolveAsset, { maxSeconds = config.maxVideoSeconds } = {}) {
  const W = Math.round(num(timeline.width, 1920)), H = Math.round(num(timeline.height, 1080));
  if (W < 320 || H < 320 || W > 3840 || H > 3840 || W % 2 || H % 2) throw new ApiError(422, "Unsupported output resolution", "validation_error");
  const tpl = getTemplate(timeline.template || timeline.templateId);
  const scenes = Array.isArray(timeline.scenes) ? timeline.scenes : [];
  if (!scenes.length) throw new ApiError(422, "The timeline has no scenes to render", "empty_timeline");
  if (scenes.length > 80) throw new ApiError(422, "Too many scenes (max 80)", "limit_exceeded");
  const audio = timeline.audio || {};
  const subs = timeline.subtitles || {};
  const warnings = [];
  const segs = [];
  const brand = timeline.branding || {};
  const projectName = brand.name || timeline.projectName || "";
  const introOn = timeline.intro?.enabled !== false && (timeline.intro?.seconds ?? tpl.intro.seconds) > 0;
  if (introOn) segs.push({ kind: "intro", duration: clamp(num(timeline.intro?.seconds, tpl.intro.seconds), 1, 10), title: timeline.intro?.title || projectName || "Demo", subtitle: timeline.intro?.subtitle || "", style: tpl.intro.style, fadeIn: true, fadeOut: true });
  scenes.forEach((s, i) => {
    const duration = clamp(num(s.duration, 5), 1, 300);
    const va = s.visual?.assetId ? resolveAsset(s.visual.assetId) : null;
    if (s.visual?.assetId && !va) warnings.push(`Scene ${i + 1}: visual asset is missing — rendered as a text card`);
    const vo = s.voice?.assetId && !audio.voiceMuted ? resolveAsset(s.voice.assetId) : null;
    if (s.voice?.assetId && !audio.voiceMuted && !vo) warnings.push(`Scene ${i + 1}: voiceover file is missing — scene will be silent`);
    const overlays = [...(s.textOverlays || [])].slice(0, 6).map((o) => ({ text: String(o.text || "").slice(0, 120), x: clamp(num(o.x, 0.5), 0, 1), y: clamp(num(o.y, 0.15), 0, 1), start: clamp(num(o.start, 0), 0, duration), end: clamp(num(o.start, 0) + num(o.duration, duration), 0, duration), size: clamp(num(o.size, 0.05), 0.02, 0.15), kind: o.kind || "text" })).filter((o) => o.text && o.end > o.start);
    segs.push({
      kind: "scene", id: s.id, duration, title: s.title, onScreenText: s.onScreenText || "", visual: va && va.kind !== "audio" ? { asset: va, trimStart: Math.max(0, num(s.visual?.trimStart, 0)), fit: s.visual?.fit || tpl.layout } : null,
      voice: vo ? { path: vo.path, offset: Math.max(0, num(s.voice?.offset, 0)), volume: clamp(num(audio.voiceVolume, 1), 0, 2) } : null,
      videoMuted: !!audio.videoMuted, camera: s.camera?.type && s.camera.type !== "none" ? s.camera : null,
      highlights: (s.highlights || []).slice(0, 4), overlays,
      captions: subs.enabled === false ? [] : (subs.captions || []).filter((c) => c.sceneId === s.id && c.end > c.start && c.text),
      fadeOut: s.transition === "fade" && i < scenes.length - 1, fadeIn: i === 0 && !introOn ? true : (i > 0 && scenes[i - 1].transition === "fade"),
    });
  });
  const outroOn = timeline.outro?.enabled !== false && (timeline.outro?.seconds ?? tpl.outro.seconds) > 0;
  if (outroOn) segs.push({ kind: "outro", duration: clamp(num(timeline.outro?.seconds, tpl.outro.seconds), 1, 10), title: timeline.outro?.title || tpl.outro.text, subtitle: timeline.outro?.subtitle || brand.url || "", style: tpl.outro.style, fadeIn: true, fadeOut: true });
  else segs[segs.length - 1].fadeOut = true;
  const total = segs.reduce((n, s) => n + s.duration, 0);
  if (total > maxSeconds) throw new ApiError(422, `Video is ${Math.round(total)}s long; the limit is ${maxSeconds}s`, "limit_exceeded");
  const logo = brand.logoAssetId ? resolveAsset(brand.logoAssetId) : null;
  return { W, H, tpl, segs, total, audio, subs, warnings, logo: logo && logo.kind === "image" ? logo : null, music: audio.music?.assetId && !audio.music.muted ? resolveAsset(audio.music.assetId) : null };
}

/* ------------------------------------------------------- segment filters --- */
function cameraFilter(cam, geom, W, H, N, S) {
  const type = cam.type;
  const strength = clamp(num(cam.strength, 1), 0.3, 2.5);
  let tx = W / 2, ty = H / 2, zmax = 1 + 0.16 * strength;
  if (cam.focus) {
    const f = mapRect(cam.focus, geom, W, H);
    tx = f.x + f.w / 2; ty = f.y + f.h / 2;
    zmax = clamp(0.7 * Math.min(W / f.w, H / f.h), 1.25, 2.6);
  } else if (type === "pan_left" || type === "pan_right") zmax = 1 + 0.25 * strength;
  const ramp = type === "focus" ? Math.min(N, 36) : N;
  const P = `min(on/${ramp},1)`;
  const E = `(3*pow(${P},2)-2*pow(${P},3))`;
  const dz = zmax - 1;
  let Z, cx, cy, xE, yE;
  if (type === "zoom_out") { Z = `${r2(zmax)}-${r2(dz)}*${E}`; cx = `(${r2(tx)}+(${r2(W / 2 - tx)})*${E})`; cy = `(${r2(ty)}+(${r2(H / 2 - ty)})*${E})`; }
  else if (type === "pan_left" || type === "pan_right") {
    Z = `${r2(zmax)}`;
    const ex = type === "pan_right" ? E : `(1-${E})`;
    xE = `(iw-iw/(${Z}))*${ex}`; yE = `(ih-ih/(${Z}))*${cam.focus ? r2(clamp((ty / H), 0, 1)) : 0.5}`;
  } else { Z = `1+${r2(dz)}*${E}`; cx = `(${r2(W / 2)}+(${r2(tx - W / 2)})*${E})`; cy = `(${r2(H / 2)}+(${r2(ty - H / 2)})*${E})`; }
  if (!xE) { xE = `max(0,min(${cx}*${S}-iw/(2*(${Z})),iw-iw/(${Z})))`; yE = `max(0,min(${cy}*${S}-ih/(2*(${Z})),ih-ih/(${Z})))`; }
  return `zoompan=z='${Z}':x='${xE}':y='${yE}':d=1:s=${W}x${H}:fps=${FPS}`;
}

export function buildSegment(seg, plan, { assPath, outPath, logo }) {
  const { W, H, tpl } = plan;
  const D = r2(seg.duration);
  const inputs = [];
  const chains = [];
  const events = [];
  const captionCfg = { ...tpl.caption, ...(plan.subs || {}) };
  const fg = tpl.colors.fg, accent = tpl.colors.accent;
  const styles = {
    Title: { font: tpl.font, size: H * (W < H ? 0.05 : 0.08), color: fg, bold: true, align: seg.style === "title-center" ? 5 : 4, marginV: H * 0.05 },
    Sub: { font: tpl.font, size: H * (W < H ? 0.028 : 0.038), color: tpl.colors.muted, align: seg.style === "title-center" ? 5 : 4 },
    Lower: { font: tpl.font, size: H * 0.036, color: "#ffffff", bold: true, box: true, boxColor: "#000000", align: 7, marginV: H * 0.05 },
    Callout: { font: tpl.font, size: H * 0.04, color: "#ffffff", bold: true, box: true, boxColor: accent, align: 5 },
    Caption: { font: FONTS.includes(captionCfg.font) ? captionCfg.font : tpl.font, size: H * clamp(num(captionCfg.size, 0.043), 0.02, 0.09), color: captionCfg.color || "#ffffff", bold: true, box: !!captionCfg.box, boxColor: "#000000", align: captionCfg.position === "middle" ? 5 : captionCfg.position === "top" ? 8 : 2, marginV: H * (captionCfg.position === "safe-bottom" ? 0.2 : captionCfg.position === "top" ? 0.07 : 0.07) },
  };
  const left = Math.round(W * 0.08);
  const titleEv = (text, sub) => {
    const pos = seg.style === "title-center" ? `\\an5\\pos(${W / 2},${H * 0.46})` : `\\an4\\pos(${left},${H * 0.45})`;
    const spos = seg.style === "title-center" ? `\\an5\\pos(${W / 2},${H * 0.58})` : `\\an4\\pos(${left},${H * 0.58})`;
    events.push({ style: "Title", start: 0.1, end: seg.duration, text: `{${pos}\\fad(400,300)}${esc(text)}` });
    if (sub) events.push({ style: "Sub", start: 0.3, end: seg.duration, text: `{${spos}\\fad(400,300)}${esc(sub)}` });
  };
  const fades = [];
  if (seg.fadeIn) fades.push(`fade=t=in:st=0:d=0.35`);
  if (seg.fadeOut) fades.push(`fade=t=out:st=${r2(Math.max(0, D - 0.35))}:d=0.35`);
  const tail = `${fades.length ? fades.join(",") + "," : ""}`;
  let hasLogoInput = false;

  if (seg.kind !== "scene" || !seg.visual) {
    inputs.push("-f", "lavfi", "-i", `color=c=${ffColor(tpl.colors.bg)}:s=${W}x${H}:r=${FPS}:d=${D}`);
    const bar = `drawbox=x=${left}:y=${Math.round(H * 0.52)}:w=${Math.round(W * 0.1)}:h=${Math.max(4, Math.round(H * 0.007))}:color=${ffColor(accent)}:t=fill`;
    if (seg.kind === "scene") {
      titleEv(seg.title, seg.onScreenText);
      for (const c of seg.captions) events.push({ style: "Caption", start: c.start, end: Math.min(c.end, seg.duration), text: `{\\fad(120,120)}${highlightWords(c.text, plan.subs?.highlightWords, plan.subs?.highlightColor || tpl.caption.highlight)}` });
    } else titleEv(seg.title, seg.subtitle);
    chains.push(`[0:v]${bar},setsar=1[bgc]`);
    chains.push(`[bgc]${tail}ass=filename=${filterPath(assPath)}:fontsdir=${filterPath(FONTS_DIR)},format=yuv420p[v]`);
  } else {
    const a = seg.visual.asset;
    const isImg = a.kind === "image";
    const N = Math.max(1, Math.round(D * FPS));
    if (isImg) inputs.push("-loop", "1", "-framerate", String(FPS), "-t", String(D), "-i", a.path);
    else inputs.push("-ss", String(r2(seg.visual.trimStart)), "-t", String(D), "-i", a.path);
    const geom = layoutGeometry(a, seg.visual.fit, W, H);
    chains.push(`[0:v]${isImg ? "" : `fps=${FPS},tpad=stop_mode=clone:stop_duration=${D},trim=duration=${D},`}setpts=PTS-STARTPTS,setsar=1[src]`);
    if (seg.visual.fit === "cover" || geom.matching) chains.push(`[src]${seg.visual.fit === "cover" ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}` : `scale=${W}:${H}`}[lay]`);
    else chains.push(`[src]split=2[bgs][fgs];[bgs]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=28:3,eq=brightness=-0.14[bgb];[fgs]scale=${W}:${H}:force_original_aspect_ratio=decrease[fgv];[bgb][fgv]overlay=(W-w)/2:(H-h)/2[lay]`);
    // highlights (drawn on the layout so they move with the camera)
    const hl = [];
    for (const h of seg.highlights) {
      const rc = mapRect(h, geom, W, H);
      const s0 = r2(clamp(num(h.start, 0.4), 0, D)), e0 = r2(clamp(num(h.start, 0.4) + num(h.duration, D - 0.4), 0, D));
      if (e0 <= s0) continue;
      const en = `enable='between(t,${s0},${e0})'`;
      if (h.style === "spotlight") {
        const dim = ffColor("#000000", 0.55);
        hl.push(`drawbox=x=0:y=0:w=${W}:h=${rc.y}:color=${dim}:t=fill:${en}`, `drawbox=x=0:y=${rc.y + rc.h}:w=${W}:h=${H - rc.y - rc.h}:color=${dim}:t=fill:${en}`, `drawbox=x=0:y=${rc.y}:w=${rc.x}:h=${rc.h}:color=${dim}:t=fill:${en}`, `drawbox=x=${rc.x + rc.w}:y=${rc.y}:w=${W - rc.x - rc.w}:h=${rc.h}:color=${dim}:t=fill:${en}`);
      }
      hl.push(`drawbox=x=${Math.max(0, rc.x - 4)}:y=${Math.max(0, rc.y - 4)}:w=${Math.min(W, rc.w + 8)}:h=${Math.min(H, rc.h + 8)}:color=${ffColor(h.color || accent, 0.95)}:t=${Math.max(3, Math.round(H * 0.005))}:${en}`);
      if (h.label) events.push({ style: "Callout", start: s0, end: e0, text: `{\\an5\\pos(${clamp(rc.x + rc.w / 2, W * 0.18, W * 0.82)},${clamp(rc.y > H * 0.15 ? rc.y - H * 0.04 : rc.y + rc.h + H * 0.05, H * 0.05, H * 0.95)})\\fad(250,250)}${esc(h.label).slice(0, 60)}` });
    }
    chains.push(`[lay]${hl.length ? hl.join(",") : "null"}[hl]`);
    if (seg.camera && N > 2) {
      const S = isImg ? 2 : 1;
      chains.push(`[hl]${isImg ? `scale=${W * S}:${H * S}:flags=bicubic,` : ""}${cameraFilter(seg.camera, geom, W, H, N, S)}[cam]`);
    } else chains.push(`[hl]null[cam]`);
    let last = "cam";
    if (logo) { hasLogoInput = true; }
    if (seg.onScreenText) events.push({ style: "Lower", start: 0.3, end: Math.max(0.6, D - 0.2), text: `{\\pos(${Math.round(W * 0.05)},${Math.round(H * 0.05)})\\fad(300,300)}${esc(seg.onScreenText)}` });
    for (const o of seg.overlays) events.push({ style: o.kind === "callout" ? "Callout" : "Title", start: o.start, end: o.end, text: `{\\an5\\pos(${Math.round(o.x * W)},${Math.round(o.y * H)})\\fs${Math.round(o.size * H)}\\fad(250,250)}${esc(o.text)}` });
    for (const c of seg.captions) events.push({ style: "Caption", start: c.start, end: Math.min(c.end, seg.duration), text: `{\\fad(100,100)}${highlightWords(c.text, plan.subs?.highlightWords, plan.subs?.highlightColor || tpl.caption.highlight)}` });
    if (hasLogoInput) { inputs.push("-loop", "1", "-framerate", String(FPS), "-t", String(D), "-i", logo.path); chains.push(`[1:v]scale=${Math.round(W * 0.09)}:-1,format=rgba,colorchannelmixer=aa=0.85[lg]`, `[${last}][lg]overlay=W-w-${Math.round(W * 0.03)}:${Math.round(H * 0.04)}[lgd]`); last = "lgd"; }
    chains.push(`[${last}]${tail}ass=filename=${filterPath(assPath)}:fontsdir=${filterPath(FONTS_DIR)},format=yuv420p[v]`);
  }
  // overlays on card scenes too
  if (!seg.visual && seg.kind === "scene") for (const o of seg.overlays) events.push({ style: "Callout", start: o.start, end: o.end, text: `{\\an5\\pos(${Math.round(o.x * W)},${Math.round(o.y * H)})\\fad(250,250)}${esc(o.text)}` });
  if (!events.length) events.push({ style: "Sub", start: 0, end: 0.01, text: " " });

  // ---- audio
  let ai = inputs.filter((x) => x === "-i").length;
  const audioParts = [];
  if (seg.voice) { inputs.push("-ss", String(r2(seg.voice.offset)), "-i", seg.voice.path); chains.push(`[${ai}:a]volume=${r2(seg.voice.volume)},aformat=sample_rates=48000:channel_layouts=stereo,apad[av]`); audioParts.push("[av]"); ai++; }
  if (seg.visual && seg.visual.asset.kind === "video" && seg.visual.asset.hasAudio && !seg.videoMuted) { chains.push(`[0:a]volume=0.7,aformat=sample_rates=48000:channel_layouts=stereo,apad[ao]`); audioParts.push("[ao]"); }
  if (!audioParts.length) { inputs.push("-f", "lavfi", "-i", `anullsrc=r=48000:cl=stereo`); chains.push(`[${ai}:a]atrim=0:${D}[a]`); }
  else if (audioParts.length === 1) chains.push(`${audioParts[0]}atrim=0:${D}[a]`);
  else chains.push(`${audioParts.join("")}amix=inputs=2:duration=longest:normalize=0,atrim=0:${D}[a]`);

  const args = [...inputs, "-filter_complex", chains.join(";"), "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(FPS), "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", "-t", String(D), "-movflags", "+faststart", outPath];
  return { args, ass: buildAss({ W, H, styles, events }) };
}

/* --------------------------------------------------------------- render --- */
export async function renderTimeline({ timeline, resolveAsset, outPath, workDir, signal, onChild, onProgress = () => {}, onLog = () => {} }) {
  const plan = buildPlan(timeline, resolveAsset);
  plan.warnings.forEach((w) => onLog(`WARN ${w}`));
  await fs.mkdir(workDir, { recursive: true });
  const done = []; let elapsed = 0;
  const weightTotal = plan.total * 1.08;
  for (let i = 0; i < plan.segs.length; i++) {
    const seg = plan.segs[i];
    const segPath = path.join(workDir, `seg-${String(i).padStart(3, "0")}.mp4`);
    const assPath = path.join(workDir, `seg-${String(i).padStart(3, "0")}.ass`);
    const { args, ass } = buildSegment(seg, plan, { assPath, outPath: segPath, logo: plan.logo });
    await fs.writeFile(assPath, ass, "utf8");
    onLog(`Rendering ${seg.kind} ${i + 1}/${plan.segs.length} (${seg.duration}s)`);
    await runFfmpeg(args, { signal, onChild, onProgress: (sec) => onProgress(((elapsed + Math.min(sec, seg.duration)) / weightTotal) * 100) });
    done.push(segPath); elapsed += seg.duration;
  }
  const list = path.join(workDir, "concat.txt");
  await fs.writeFile(list, done.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"));
  onLog("Concatenating segments" + (plan.music ? " and mixing background music" : ""));
  const finalArgs = ["-f", "concat", "-safe", "0", "-i", list];
  if (plan.music) {
    finalArgs.push("-stream_loop", "-1", "-i", plan.music.path, "-filter_complex", `[1:a]volume=${r2(clamp(num(plan.audio.music?.volume, 0.18), 0, 1.5))},aformat=sample_rates=48000:channel_layouts=stereo[m];[0:a][m]amix=inputs=2:duration=first:normalize=0[a]`, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k");
  } else finalArgs.push("-c", "copy");
  finalArgs.push("-t", String(r2(plan.total)), "-movflags", "+faststart", outPath);
  await runFfmpeg(finalArgs, { signal, onChild });
  const info = await probe(outPath);
  if (!info.hasVideo || !info.duration || Math.abs(info.duration - plan.total) > 1.5) throw new Error(`Render verification failed (duration ${info.duration}s, expected ~${plan.total}s)`);
  const stat = await fs.stat(outPath);
  await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  onProgress(99);
  return { duration: info.duration, width: info.width, height: info.height, size: stat.size, hasAudio: info.hasAudio, warnings: plan.warnings };
}
