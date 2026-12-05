"use client";
import { useEffect, useMemo, useRef } from "react";
import { fmtTime } from "@/components/api";
import { Btn, cx } from "@/components/ui";
import { offsetsOf } from "@/lib/timeline";

export function Preview({ tl, assets, t, playing, setT, setPlaying }) {
  const offs = useMemo(() => offsetsOf(tl.scenes), [tl.scenes]);
  const total = tl.scenes.reduce((n, s) => n + s.duration, 0);
  const idx = Math.max(0, offs.findLastIndex((o) => o <= t + 0.0001));
  const sc = tl.scenes[idx]; const local = sc ? t - offs[idx] : 0;
  const vid = useRef(null), voice = useRef(null), music = useRef(null);
  const va = sc?.visual?.assetId ? assets[sc.visual.assetId] : null;
  const vo = sc?.voice?.assetId ? assets[sc.voice.assetId] : null;
  const mu = tl.audio?.music?.assetId ? assets[tl.audio.music.assetId] : null;
  // sync media elements on scrub / scene change
  useEffect(() => {
    if (vid.current && va?.mime?.startsWith("video")) { const want = (sc.visual.trimStart || 0) + local; if (Math.abs(vid.current.currentTime - want) > 0.4 || !playing) vid.current.currentTime = want; }
    if (voice.current && vo) { const want = (sc.voice.offset || 0) + local; if (Math.abs(voice.current.currentTime - want) > 0.4 || !playing) voice.current.currentTime = want; }
    if (music.current && mu) { if (Math.abs(music.current.currentTime - (t % (mu.durationSec || 9999))) > 0.6 || !playing) music.current.currentTime = t % (mu.durationSec || 9999); }
  }, [idx, playing, Math.floor(t * 2)]); // eslint-disable-line
  useEffect(() => {
    for (const [el, on] of [[vid.current, va?.mime?.startsWith("video")], [voice.current, vo], [music.current, mu]]) { if (!el) continue; if (playing && on) el.play().catch(() => {}); else el.pause(); }
  }, [playing, idx, va?.id, vo?.id, mu?.id]);
  useEffect(() => { if (voice.current) { voice.current.volume = Math.min(1, tl.audio.voiceVolume ?? 1); voice.current.muted = !!tl.audio.voiceMuted; } if (music.current) { music.current.volume = Math.min(1, tl.audio.music?.volume ?? 0.2); music.current.muted = !!tl.audio.music?.muted; } if (vid.current) vid.current.muted = !!tl.audio.videoMuted; });
  const cam = sc?.camera; const f = cam?.focus; const p = Math.min(1, local / Math.max(1, sc?.duration || 1));
  let transform = "none", origin = "50% 50%";
  if (cam && cam.type !== "none") {
    const z = f ? Math.min(2.4, 0.7 / Math.max(f.w, f.h)) : 1 + 0.16 * (cam.strength || 1);
    origin = f ? `${(f.x + f.w / 2) * 100}% ${(f.y + f.h / 2) * 100}%` : "50% 50%";
    const e = p * p * (3 - 2 * p);
    const s = cam.type === "zoom_out" ? z - (z - 1) * e : cam.type === "focus" ? 1 + (z - 1) * Math.min(1, local / 1.2) : cam.type === "zoom_in" ? 1 + (z - 1) * e : z;
    const tx = cam.type === "pan_right" ? -(z - 1) * 50 * (e - 0.5) * 2 : cam.type === "pan_left" ? (z - 1) * 50 * (e - 0.5) * 2 : 0;
    transform = `scale(${s}) translateX(${tx}%)`;
  }
  const cap = (tl.subtitles?.captions || []).find((c) => c.sceneId === sc?.id && local >= c.start && local <= c.end);
  const st = tl.subtitles || {};
  const posCls = st.position === "top" ? "top-[6%]" : st.position === "middle" ? "top-1/2 -translate-y-1/2" : st.position === "safe-bottom" ? "bottom-[20%]" : "bottom-[6%]";
  const hw = (st.highlightWords || []).map((w) => w.toLowerCase());
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 p-3">
      <div className="relative min-h-0 max-w-full overflow-hidden rounded-md border border-line bg-black" style={{ aspectRatio: `${tl.width}/${tl.height}`, maxHeight: "100%", height: tl.width < tl.height ? "100%" : undefined, width: tl.width < tl.height ? undefined : "100%", maxWidth: tl.width < tl.height ? undefined : 760 }}>
        {sc ? <>
          {!va && <div className="absolute inset-0 grid place-items-center bg-[#101113] p-6 text-center"><div><div className="text-2xl font-bold">{sc.title}</div>{sc.onScreenText && <div className="mt-2 text-mute">{sc.onScreenText}</div>}<div className="mt-3 text-[11px] text-mute/60">text card — attach a screenshot or recording</div></div></div>}
          {va && <div className="absolute inset-0" style={{ transform, transformOrigin: origin }}>
            {va.mime.startsWith("video") ? <video ref={vid} src={va.url} muted playsInline className={cx("h-full w-full", sc.visual.fit === "cover" ? "object-cover" : "object-contain")} /> : <img src={va.url} alt="" className={cx("h-full w-full", sc.visual.fit === "cover" ? "object-cover" : "object-contain")} />}
            {sc.highlights?.map((h, i) => local >= (h.start ?? 0) && local <= (h.start ?? 0) + (h.duration ?? 99) && <div key={i} className="absolute rounded border-4 border-accent2" style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%`, width: `${h.w * 100}%`, height: `${h.h * 100}%`, boxShadow: h.style === "spotlight" ? "0 0 0 9999px rgba(0,0,0,.55)" : undefined }}>{h.label && <span className="absolute -top-7 left-0 whitespace-nowrap rounded bg-accent px-2 py-0.5 text-xs font-semibold text-accent-ink">{h.label}</span>}</div>)}
          </div>}
          {va && sc.onScreenText && <div className="absolute left-[4%] top-[5%] rounded bg-black/70 px-2 py-1 text-xs font-bold">{sc.onScreenText}</div>}
          {sc.textOverlays?.map((o, i) => local >= o.start && local <= o.start + o.duration && <div key={i} className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded bg-accent px-3 py-1 font-bold text-accent-ink" style={{ left: `${o.x * 100}%`, top: `${o.y * 100}%`, fontSize: `${Math.max(10, (o.size || 0.05) * 300)}px` }}>{o.text}</div>)}
          {st.enabled !== false && cap && <div className={cx("absolute left-1/2 max-w-[88%] -translate-x-1/2 rounded px-3 py-1 text-center font-bold", posCls, st.box ? "bg-black/75" : "[text-shadow:0_1px_4px_#000]")} style={{ color: st.color || "#fff", fontSize: `${Math.max(10, (st.size || 0.043) * 330)}px`, fontFamily: st.font }}>{cap.text.split(/(\s+)/).map((w, i) => <span key={i} style={hw.includes(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")) ? { color: st.highlightColor } : undefined}>{w}</span>)}</div>}
          {vo && <audio ref={voice} src={vo.url} preload="auto" />}
          {mu && <audio ref={music} src={mu.url} preload="auto" loop />}
        </> : <div className="grid h-full place-items-center text-mute">No scenes</div>}
      </div>
      <div className="flex w-full max-w-[760px] items-center gap-3">
        <Btn size="sm" variant="primary" onClick={() => { if (!playing && t >= total - 0.05) setT(0); setPlaying(!playing); }} aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▶"}</Btn>
        <input aria-label="Seek" type="range" min={0} max={Math.max(0.1, total)} step={0.05} value={t} onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} className="flex-1 accent-accent" />
        <span className="w-24 text-right text-xs tabular-nums text-mute">{fmtTime(t)} / {fmtTime(total)}</span>
      </div>
      <p className="text-[11px] text-mute">Preview approximates camera motion; intro/outro cards and exact transitions are added by FFmpeg at render.</p>
    </div>
  );
}
