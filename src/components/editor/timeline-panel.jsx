"use client";
import { useRef } from "react";
import { fmtTime } from "@/components/api";
import { cx } from "@/components/ui";
import { clampDuration } from "@/lib/timeline";

const TrackLabel = ({ name, extra }) => <div className="sticky left-0 z-10 flex h-9 w-28 shrink-0 items-center gap-1 border-r border-line bg-panel px-2 text-[11px] text-mute"><span className="flex-1 truncate">{name}</span>{extra}</div>;
const RowBase = ({ children, label, extra, W }) => <div className="flex border-b border-line"><TrackLabel name={label} extra={extra} /><div className="relative h-9" style={{ width: W }}>{children}</div></div>;

/** Multi-track timeline: ruler, scene blocks (drag to reorder, drag the edge to resize), audio, subtitles and effects rows. */
export function TimelinePanel({ tl, assets, offs, total, pps, t, sel, select, seek, apply, live, snapshot, commit, onReorder }) {
  const dnd = useRef(null);
  const drag = useRef(null);
  const W = Math.max(total * pps + 40, 600);
  const ticks = Array.from({ length: Math.ceil(total / (pps < 30 ? 10 : 5)) + 1 }, (_, i) => i * (pps < 30 ? 10 : 5));
  const blk = (s, i) => ({ left: offs[i] * pps, width: Math.max(8, s.duration * pps - 2) });
  const startResize = (e, i) => {
    e.stopPropagation(); e.preventDefault();
    drag.current = { i, x: e.clientX, base: tl.scenes[i].duration, snap: snapshot() };
    const move = (ev) => { const d = drag.current; const nd = clampDuration(d.base + (ev.clientX - d.x) / pps); live((n) => { n.scenes[d.i].duration = nd; }); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); const d = drag.current; drag.current = null; if (d) commit(d.snap); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  return (
      <div className="h-[290px] shrink-0 overflow-auto border-t border-line bg-bg" >
        <div style={{ width: W + 112 }}>
          <div className="sticky top-0 z-20 flex border-b border-line bg-panel"><div className="sticky left-0 z-10 w-28 shrink-0 border-r border-line bg-panel" />
            <div className="relative h-6 cursor-pointer" style={{ width: W }} onClick={(e) => { const x = e.clientX - e.currentTarget.getBoundingClientRect().left; seek(Math.max(0, Math.min(total, x / pps))); }}>
              {ticks.map((s) => <div key={s} className="absolute top-0 h-full border-l border-line pl-1 text-[10px] text-mute" style={{ left: s * pps }}>{fmtTime(s)}</div>)}</div></div>
          <div className="relative">
            <div className="pointer-events-none absolute bottom-0 top-0 z-30 w-px bg-red-400" style={{ left: 112 + t * pps }}><div className="-ml-1.5 h-3 w-3 rounded-b bg-red-400" /></div>
            <RowBase W={W} label="Video">{tl.scenes.map((s, i) => s.visual.type === "video" && <div key={s.id} onClick={() => select(s.id, offs[i])} className={cx("absolute top-1 h-7 cursor-pointer truncate rounded bg-[#2f6b45]/80 px-1.5 text-[11px] leading-7", sel === s.id && "ring-2 ring-white")} style={blk(s, i)}>{s.title}</div>)}</RowBase>
            <RowBase W={W} label="Scenes · Images">{tl.scenes.map((s, i) => (
              <div key={s.id} draggable onDragStart={() => (dnd.current = i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (dnd.current !== null) onReorder(dnd.current, i); dnd.current = null; }} onClick={() => select(s.id, offs[i])} title="Drag to reorder · drag the right edge to change duration"
                className={cx("absolute top-1 h-7 cursor-grab select-none overflow-hidden rounded px-1.5 text-[11px] leading-7", s.visual.type === "image" ? "bg-[#2d5a73]/80" : s.visual.type === "video" ? "bg-emerald-700/40" : "bg-slate-600/60", sel === s.id && "ring-2 ring-white")} style={blk(s, i)}>
                <span className="mr-1 text-white/60">{i + 1}</span>{s.title}{s.transition === "fade" && <span className="absolute right-3 top-0 text-[9px] text-white/60">⟋</span>}
                <span onPointerDown={(e) => startResize(e, i)} className="absolute right-0 top-0 h-full w-2.5 cursor-ew-resize bg-white/30 hover:bg-white/60" aria-label="Resize duration" /></div>))}</RowBase>
            <RowBase W={W} label="Voiceover" extra={<><button title={tl.audio.voiceMuted ? "Unmute" : "Mute"} aria-label="Mute voiceover" className={tl.audio.voiceMuted ? "text-bad" : "text-ok"} onClick={() => apply((n) => { n.audio.voiceMuted = !n.audio.voiceMuted; })}>{tl.audio.voiceMuted ? "🔇" : "🔊"}</button><input aria-label="Voiceover volume" type="range" min={0} max={2} step={0.1} value={tl.audio.voiceVolume} onChange={(e) => apply((n) => { n.audio.voiceVolume = Number(e.target.value); }, "vvol")} className="w-10 accent-accent" /></>}>
              {tl.scenes.map((s, i) => s.voice?.assetId && <div key={s.id} className={cx("absolute top-1 h-7 overflow-hidden rounded px-1 text-[10px] leading-7", tl.audio.voiceMuted ? "bg-slate-700/40 text-mute" : s.voice.isMock ? "bg-amber-600/50" : "bg-[#6a58c9]/70")} style={{ left: offs[i] * pps, width: Math.max(6, Math.min((s.voice.duration || s.duration) - (s.voice.offset || 0), s.duration) * pps - 2), backgroundImage: "repeating-linear-gradient(90deg, rgba(255,255,255,.12) 0 2px, transparent 2px 5px)" }}>{s.voice.isMock ? "mock " : ""}VO</div>)}</RowBase>
            <RowBase W={W} label="Music" extra={<><button aria-label="Mute music" className={tl.audio.music?.muted ? "text-bad" : "text-ok"} onClick={() => apply((n) => { n.audio.music = { ...(n.audio.music || {}), muted: !n.audio.music?.muted }; })}>{tl.audio.music?.muted ? "🔇" : "🔊"}</button><input aria-label="Music volume" type="range" min={0} max={1} step={0.02} value={tl.audio.music?.volume ?? 0.18} onChange={(e) => apply((n) => { n.audio.music = { ...(n.audio.music || {}), volume: Number(e.target.value) }; }, "mvol")} className="w-10 accent-accent" /></>}>
              {tl.audio.music?.assetId ? <div className={cx("absolute top-1 h-7 rounded px-2 text-[11px] leading-7", tl.audio.music.muted ? "bg-slate-700/40" : "bg-pink-600/50")} style={{ left: 0, width: Math.max(10, total * pps) }}>♪ {assets[tl.audio.music.assetId]?.name || "music"}</div> : <span className="px-2 text-[11px] leading-9 text-mute/60">no music — choose one in Video settings</span>}</RowBase>
            <RowBase W={W} label="Subtitles" extra={<button aria-label="Toggle subtitles" className={tl.subtitles?.enabled === false ? "text-bad" : "text-ok"} onClick={() => apply((n) => { n.subtitles.enabled = n.subtitles.enabled === false; })}>{tl.subtitles?.enabled === false ? "off" : "on"}</button>}>
              {(tl.subtitles?.captions || []).map((c) => { const i = tl.scenes.findIndex((s) => s.id === c.sceneId); return i >= 0 && <div key={c.id} className={cx("absolute top-1.5 h-6 overflow-hidden rounded px-1 text-[10px] leading-6", tl.subtitles.enabled === false ? "bg-slate-700/40 text-mute" : "bg-yellow-600/50")} style={{ left: (offs[i] + c.start) * pps, width: Math.max(4, (c.end - c.start) * pps - 1) }}>{c.text}</div>; })}</RowBase>
            <RowBase W={W} label="Text overlays">{tl.scenes.map((s, i) => [...(s.onScreenText ? [{ text: s.onScreenText, start: 0.3, duration: s.duration - 0.5 }] : []), ...(s.textOverlays || [])].map((o, k) => <div key={`${s.id}${k}`} className="absolute top-1.5 h-6 overflow-hidden rounded bg-[#7a5bd0]/50 px-1 text-[10px] leading-6" style={{ left: (offs[i] + o.start) * pps, width: Math.max(6, o.duration * pps - 1) }}>{o.text}</div>))}</RowBase>
            <RowBase W={W} label="Motion effects">{tl.scenes.map((s, i) => [...(s.camera && s.camera.type !== "none" ? [{ l: `⌖ ${s.camera.type}`, start: 0, d: s.duration }] : []), ...(s.highlights || []).map((h) => ({ l: `▭ ${h.label || h.style}`, start: h.start ?? 0, d: h.duration ?? s.duration }))].map((m, k) => <div key={`${s.id}${k}`} className={cx("absolute h-3.5 overflow-hidden rounded px-1 text-[9px] leading-[14px]", k === 0 ? "top-1 bg-orange-600/60" : "top-[19px] bg-cyan-600/60")} style={{ left: (offs[i] + m.start) * pps, width: Math.max(6, m.d * pps - 1) }}>{m.l}</div>))}</RowBase>
          </div>
        </div>
      </div>
  );
}
