"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { api, useLoad, fmtTime } from "@/components/api";
import { useApp, NeedProject } from "@/components/shell";
import { Btn, Badge, Field, Input, Select, Textarea, Notice, ErrorBox, Empty, Spinner, statusTone, cx, useToast } from "@/components/ui";

const PPS_DEFAULT = 46;
const RES = { "1920x1080": "16:9 · 1920×1080", "1280x720": "16:9 · 1280×720", "1080x1920": "9:16 · 1080×1920", "1080x1080": "1:1 · 1080×1080" };
const CAMS = ["none", "zoom_in", "zoom_out", "pan_left", "pan_right", "focus"];
const offsetsOf = (scenes) => { let t = 0; return scenes.map((s) => { const o = t; t += s.duration; return o; }); };
const clone = (x) => JSON.parse(JSON.stringify(x));
const r1 = (n) => Math.round(n * 10) / 10;

const TrackLabel = ({ name, extra }) => <div className="sticky left-0 z-10 flex h-9 w-28 shrink-0 items-center gap-1 border-r border-line bg-panel px-2 text-[11px] text-mute"><span className="flex-1 truncate">{name}</span>{extra}</div>;
const RowBase = ({ children, label, extra, W }) => <div className="flex border-b border-line"><TrackLabel name={label} extra={extra} /><div className="relative h-9" style={{ width: W }}>{children}</div></div>;

function Preview({ tl, assets, t, playing, setT, setPlaying }) {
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

function Inner() {
  const { project } = useApp(); const toast = useToast(); const router = useRouter(); const sp = useSearchParams();
  const drafts = useLoad(() => api(`/projects/${project.id}/drafts`), [project.id]);
  const scripts = useLoad(() => api(`/projects/${project.id}/scripts`), [project.id]);
  const [didSel, setDid] = useState(sp.get("draft"));
  const did = didSel || drafts.data?.drafts?.[0]?.id || null;
  const full = useLoad(() => (did ? api(`/drafts/${did}`) : Promise.resolve(null)), [did]);
  const [tl, setTl] = useState(null); const [draft, setDraft] = useState(null);
  const hist = useRef({ past: [], future: [], lastKey: "", lastAt: 0 });
  const [dirty, setDirty] = useState(false); const [saving, setSaving] = useState(false); const [err, setErr] = useState("");
  const [sel, setSel] = useState(null); const [t, setT] = useState(0); const [playing, setPlaying] = useState(false);
  const [pps, setPps] = useState(PPS_DEFAULT); const [, force] = useState(0);
  const [creating, setCreating] = useState({ scriptId: "", resolution: "1920x1080", busy: false });
  // Loads the fetched draft into the editable timeline state (and resets undo history) whenever a new draft/version arrives.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (full.data) { setTl(clone(full.data.draft.timeline)); setDraft(full.data.draft); hist.current = { past: [], future: [], lastKey: "", lastAt: 0 }; setDirty(false); setSel(full.data.draft.timeline.scenes[0]?.id || null); setT(0); setPlaying(false); } }, [full.data]);
  const assets = useMemo(() => Object.fromEntries((full.data?.assets || []).map((a) => [a.id, a])), [full.data]);
  const assetList = full.data?.assets || [];

  const apply = useCallback((fn, key = "") => {
    setTl((cur) => {
      const next = clone(cur); fn(next);
      const h = hist.current; const now = Date.now();
      if (!(key && key === h.lastKey && now - h.lastAt < 900)) { h.past.push(clone(cur)); if (h.past.length > 100) h.past.shift(); }
      h.lastKey = key; h.lastAt = now; h.future = []; return next;
    });
    setDirty(true);
  }, []);
  const undo = useCallback(() => { const h = hist.current; if (!h.past.length) return; setTl((cur) => { h.future.push(clone(cur)); return h.past.pop(); }); setDirty(true); force((x) => x + 1); }, []);
  const redo = useCallback(() => { const h = hist.current; if (!h.future.length) return; setTl((cur) => { h.past.push(clone(cur)); return h.future.pop(); }); setDirty(true); force((x) => x + 1); }, []);
  useEffect(() => {
    const k = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
      else if (e.code === "Space") { e.preventDefault(); setPlaying((p) => !p); }
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [undo, redo]);
  // playback clock
  const total = tl ? tl.scenes.reduce((n, s) => n + s.duration, 0) : 0;
  useEffect(() => {
    if (!playing) return; let last = performance.now(); let raf;
    const step = (now) => { const dt = (now - last) / 1000; last = now; setT((x) => { const n = x + dt; if (n >= total) { setPlaying(false); return total; } return n; }); raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [playing, total]);

  const save = async () => { setSaving(true); setErr(""); try { const r = await api(`/drafts/${did}`, { method: "PUT", body: { timeline: tl } }); setDraft(r.draft); setDirty(false); toast("Draft saved"); drafts.reload(true); } catch (e) { setErr(e.message); } finally { setSaving(false); } };
  const approve = async () => { try { if (dirty) await save(); const r = await api(`/drafts/${did}/approve`, { method: "POST" }); setDraft(r.draft); toast("Draft approved for export"); } catch (e) { setErr(e.message); } };
  const create = async () => { setCreating({ ...creating, busy: true }); setErr(""); try { const r = await api(`/projects/${project.id}/drafts`, { method: "POST", body: { scriptId: creating.scriptId, resolution: creating.resolution } }); setDid(r.draft.id); drafts.reload(true); toast("Draft created from your approved script, voiceover and footage"); } catch (e) { setErr(e.message); } finally { setCreating((c) => ({ ...c, busy: false })); } };

  const scene = tl?.scenes.find((s) => s.id === sel);
  const si = tl?.scenes.findIndex((s) => s.id === sel);
  const offs = useMemo(() => (tl ? offsetsOf(tl.scenes) : []), [tl]);
  const upd = (k, v, key) => apply((n) => { n.scenes[si][k] = v; }, key || `s-${sel}-${k}`);
  const updV = (k, v) => apply((n) => { n.scenes[si].visual[k] = v; }, `v-${sel}-${k}`);
  const setVisual = (id) => apply((n) => { const a = assets[id]; n.scenes[si].visual = { ...n.scenes[si].visual, assetId: id || null, type: a ? (a.mime.startsWith("video") ? "video" : "image") : "card", trimStart: 0 }; if (a?.mime.startsWith("video") && a.durationSec) { /* keep scene duration */ } });
  const reorder = (from, to) => { if (from === to) return; apply((n) => { const [m] = n.scenes.splice(from, 1); n.scenes.splice(to, 0, m); }); };
  const del = () => { if (tl.scenes.length < 2) return toast("A video needs at least one scene", "warn"); apply((n) => { n.scenes.splice(si, 1); }); setSel(tl.scenes[Math.max(0, si - 1)]?.id); };
  const split = async () => {
    const at = t - offs[si]; if (!(at > 0.5 && at < scene.duration - 0.5)) return toast("Move the playhead inside the selected scene (≥0.5s from each end) to split", "warn");
    apply((n) => {
      const s = n.scenes[si]; const words = s.narration.split(/\s+/).filter(Boolean); const k = Math.round((words.length * at) / s.duration);
      const b = clone(s); b.id = Math.random().toString(36).slice(2, 12); b.title = `${s.title} (2)`; b.duration = r1(s.duration - at); b.narration = words.slice(k).join(" "); b.onScreenText = ""; b.highlights = []; b.textOverlays = []; b.visual.trimStart = r1((s.visual.trimStart || 0) + at); if (s.voice) b.voice = { ...s.voice, offset: r1((s.voice.offset || 0) + at) };
      s.duration = r1(at); s.narration = words.slice(0, k).join(" "); s.transition = "cut"; s.highlights = (s.highlights || []).filter((h) => (h.start ?? 0) < at); n.scenes.splice(si + 1, 0, b);
      n.subtitles.captions = (n.subtitles.captions || []).filter((c) => c.sceneId !== s.id);
    }); toast("Scene split — regenerate captions in the Subtitles studio");
  };
  // resize drag
  const drag = useRef(null);
  const startResize = (e, i) => {
    e.stopPropagation(); e.preventDefault(); const base = tl.scenes[i].duration; drag.current = { i, x: e.clientX, base, snap: clone(tl) };
    const move = (ev) => { const d = drag.current; const nd = Math.min(300, Math.max(1, r1(d.base + (ev.clientX - d.x) / pps))); setTl((cur) => { const n = clone(cur); n.scenes[d.i].duration = nd; return n; }); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); const d = drag.current; hist.current.past.push(d.snap); hist.current.future = []; setDirty(true); drag.current = null; force((x) => x + 1); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const dnd = useRef(null);
  const approvedScripts = (scripts.data?.scripts || []).filter((s) => s.status === "approved");

  if (drafts.loading && !drafts.data) return <div className="grid h-full place-items-center"><Spinner /></div>;
  if (!drafts.data?.drafts.length) return (
    <div className="mx-auto max-w-xl p-6"><Empty title="Create your first video draft" hint="A draft combines your approved script, voiceover audio and the screenshots/recordings assigned to each scene.">
      {approvedScripts.length === 0 ? <div className="space-y-2"><Notice>You need an approved script first.</Notice><Link href="/script"><Btn variant="primary">Open Script Studio</Btn></Link></div> :
        <div className="w-80 space-y-3 text-left"><Field label="Approved script"><Select value={creating.scriptId} onChange={(e) => setCreating({ ...creating, scriptId: e.target.value })}><option value="">Select…</option>{approvedScripts.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</Select></Field>
          <Field label="Aspect ratio / resolution"><Select value={creating.resolution} onChange={(e) => setCreating({ ...creating, resolution: e.target.value })}>{Object.entries(RES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Btn variant="primary" className="w-full" onClick={create} loading={creating.busy} disabled={!creating.scriptId}>Create draft</Btn><ErrorBox error={err} /></div>}</Empty></div>);
  if (!tl) return <div className="grid h-full place-items-center"><Spinner /></div>;

  const W = Math.max(total * pps + 40, 600);
  const ticks = Array.from({ length: Math.ceil(total / (pps < 30 ? 10 : 5)) + 1 }, (_, i) => i * (pps < 30 ? 10 : 5));
  const blk = (s, i) => ({ left: offs[i] * pps, width: Math.max(8, s.duration * pps - 2) });
  return (
    <div className="flex h-full flex-col">
      {/* top bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <Select aria-label="Draft" className="!w-56" value={did || ""} onChange={(e) => { if (dirty && !confirm("Discard unsaved changes?")) return; setDid(e.target.value); }}>{drafts.data.drafts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        <Badge tone={statusTone(draft?.status)}>{draft?.status}</Badge>{dirty && <Badge tone="warn">unsaved</Badge>}
        {/* eslint-disable-next-line react-hooks/refs */}
        <Btn size="sm" onClick={undo} disabled={!hist.current.past.length} aria-label="Undo">↶ Undo</Btn><Btn size="sm" onClick={redo} disabled={!hist.current.future.length} aria-label="Redo">↷ Redo</Btn>
        <label className="ml-2 flex items-center gap-1 text-xs text-mute">Zoom<input type="range" min={14} max={120} value={pps} onChange={(e) => setPps(Number(e.target.value))} className="w-24 accent-accent" /></label>
        <div className="ml-auto flex items-center gap-2"><ErrorBox error={err} /><Btn size="sm" onClick={save} loading={saving} disabled={!dirty}>Save</Btn><Btn size="sm" variant="primary" onClick={approve}>Approve for export</Btn><Link href="/exports"><Btn size="sm" variant="ok">Exports →</Btn></Link></div>
      </div>
      {/* preview + inspector */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[1fr_340px]">
        <div className="min-h-[260px] min-w-0 bg-bg"><Preview tl={tl} assets={assets} t={t} playing={playing} setT={setT} setPlaying={setPlaying} /></div>
        <div className="max-h-[40vh] overflow-y-auto border-l border-line bg-panel p-3 lg:max-h-none">
          {scene ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2"><Badge tone="accent">Scene {si + 1}</Badge><span className="flex-1 truncate text-sm font-medium">{scene.title}</span><Btn size="sm" onClick={split}>Split @ playhead</Btn><Btn size="sm" variant="danger" onClick={del}>Delete</Btn></div>
              <Field label="Title"><Input value={scene.title} onChange={(e) => upd("title", e.target.value)} /></Field>
              <Field label="Narration (captions follow this text)"><Textarea rows={3} value={scene.narration} onChange={(e) => upd("narration", e.target.value)} /></Field>
              <div className="grid grid-cols-2 gap-2"><Field label="Duration (s)"><Input type="number" min={1} max={300} step={0.1} value={scene.duration} onChange={(e) => upd("duration", Math.max(1, Number(e.target.value)))} /></Field>
                <Field label="Transition → next"><Select value={scene.transition} onChange={(e) => upd("transition", e.target.value)}><option value="fade">fade</option><option value="cut">cut</option></Select></Field></div>
              {scene.voice?.duration && <Btn size="sm" onClick={() => upd("duration", r1(scene.voice.duration - (scene.voice.offset || 0) + 0.4))}>Fit duration to voiceover ({r1(scene.voice.duration - (scene.voice.offset || 0))}s)</Btn>}
              {scene.voice?.isMock && <Notice>This scene&apos;s voiceover is from the MOCK provider.</Notice>}
              <hr className="border-line" />
              <Field label="Visual (screenshot / recording)"><Select value={scene.visual.assetId || ""} onChange={(e) => setVisual(e.target.value)}><option value="">Text card (no visual)</option>{assetList.filter((a) => a.mime.startsWith("image") || a.mime.startsWith("video")).filter((a) => a.kind !== "export").map((a) => <option key={a.id} value={a.id}>{a.kind}: {a.name.slice(0, 40)}</option>)}</Select></Field>
              {scene.visual.assetId && <div className="grid grid-cols-2 gap-2"><Field label="Framing"><Select value={scene.visual.fit} onChange={(e) => updV("fit", e.target.value)}><option value="contain">Fit (blurred fill)</option><option value="cover">Fill / crop</option></Select></Field>
                {scene.visual.type === "video" && <Field label="Trim start (s)"><Input type="number" min={0} step={0.1} value={scene.visual.trimStart || 0} onChange={(e) => updV("trimStart", Math.max(0, Number(e.target.value)))} /></Field>}</div>}
              {scene.visual.assetId && assets[scene.visual.assetId]?.meta?.elements?.length > 0 && <Field label="Focus on captured element" hint="Real UI elements detected on this capture"><Select value="" onChange={(e) => { const el = assets[scene.visual.assetId].meta.elements.find((x) => x.id === e.target.value); if (el) apply((n) => { n.scenes[si].camera = { type: "focus", strength: 1.2, focus: el.box }; n.scenes[si].highlights = [{ ...el.box, style: "outline", label: String(el.text).slice(0, 40), start: 0.8, duration: Math.max(1.5, scene.duration - 1.4) }]; }); }}><option value="">Choose element…</option>{assets[scene.visual.assetId].meta.elements.map((x) => <option key={x.id} value={x.id}>{x.text.slice(0, 50)}</option>)}</Select></Field>}
              <div className="grid grid-cols-2 gap-2"><Field label="Camera motion"><Select value={scene.camera?.type || "none"} onChange={(e) => apply((n) => { n.scenes[si].camera = { ...(n.scenes[si].camera || {}), type: e.target.value, strength: n.scenes[si].camera?.strength || 1 }; })}>{CAMS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
                <Field label={`Strength ${scene.camera?.strength ?? 1}`}><input type="range" min={0.4} max={2.4} step={0.1} value={scene.camera?.strength ?? 1} onChange={(e) => apply((n) => { n.scenes[si].camera = { ...(n.scenes[si].camera || { type: "none" }), strength: Number(e.target.value) }; }, `cam-${sel}`)} className="w-full accent-accent" /></Field></div>
              {scene.camera?.focus ? <div><div className="mb-1 flex items-center justify-between text-[11px] text-mute"><span>Focus / crop region (% of frame)</span><button className="text-bad" onClick={() => apply((n) => { n.scenes[si].camera.focus = null; })}>clear</button></div><div className="grid grid-cols-4 gap-1.5">{["x", "y", "w", "h"].map((k) => <Input key={k} aria-label={k} type="number" min={0} max={100} value={Math.round(scene.camera.focus[k] * 100)} onChange={(e) => apply((n) => { n.scenes[si].camera.focus[k] = Math.min(1, Math.max(0, Number(e.target.value) / 100)); }, `foc-${sel}${k}`)} />)}</div></div> : scene.visual.assetId && <Btn size="sm" onClick={() => apply((n) => { n.scenes[si].camera = { ...(n.scenes[si].camera || { type: "focus", strength: 1.2 }), focus: { x: 0.25, y: 0.25, w: 0.4, h: 0.3 } }; })}>+ Set focus region</Btn>}
              <Field label="On-screen text"><Input value={scene.onScreenText} onChange={(e) => upd("onScreenText", e.target.value)} /></Field>
              <div><div className="mb-1 flex items-center justify-between text-xs font-medium text-mute">Highlights<Btn size="sm" variant="ghost" onClick={() => apply((n) => { (n.scenes[si].highlights ||= []).push({ x: 0.3, y: 0.3, w: 0.3, h: 0.2, style: "outline", label: "", start: 0.5, duration: Math.max(1, scene.duration - 1) }); })}>+ Add</Btn></div>
                {(scene.highlights || []).map((h, i) => <div key={i} className="mb-1.5 grid grid-cols-[1fr_1fr_auto] gap-1.5 rounded border border-line p-1.5"><Input aria-label="Label" placeholder="Label" value={h.label || ""} onChange={(e) => apply((n) => { n.scenes[si].highlights[i].label = e.target.value; }, `hl-${sel}${i}`)} /><Select value={h.style} onChange={(e) => apply((n) => { n.scenes[si].highlights[i].style = e.target.value; })}><option value="outline">outline</option><option value="spotlight">spotlight</option></Select><button aria-label="Remove highlight" className="px-1 text-bad" onClick={() => apply((n) => { n.scenes[si].highlights.splice(i, 1); })}>✕</button>
                  {["x", "y", "w", "h"].map((k) => <Input key={k} aria-label={k} type="number" min={0} max={100} value={Math.round(h[k] * 100)} onChange={(e) => apply((n) => { n.scenes[si].highlights[i][k] = Math.min(1, Math.max(0.01, Number(e.target.value) / 100)); }, `hlr-${sel}${i}${k}`)} />)}</div>)}</div>
              <div><div className="mb-1 flex items-center justify-between text-xs font-medium text-mute">Text overlays<Btn size="sm" variant="ghost" onClick={() => apply((n) => { (n.scenes[si].textOverlays ||= []).push({ text: "Callout", x: 0.5, y: 0.12, start: 0.5, duration: Math.min(3, scene.duration - 0.5), size: 0.05, kind: "callout" }); })}>+ Add</Btn></div>
                {(scene.textOverlays || []).map((o, i) => <div key={i} className="mb-1.5 grid grid-cols-[1fr_60px_60px_auto] gap-1.5"><Input aria-label="Overlay text" value={o.text} onChange={(e) => apply((n) => { n.scenes[si].textOverlays[i].text = e.target.value; }, `ov-${sel}${i}`)} /><Input aria-label="Start" type="number" step={0.1} value={o.start} onChange={(e) => apply((n) => { n.scenes[si].textOverlays[i].start = Number(e.target.value); }, `ovs-${sel}${i}`)} /><Input aria-label="Duration" type="number" step={0.1} value={o.duration} onChange={(e) => apply((n) => { n.scenes[si].textOverlays[i].duration = Number(e.target.value); }, `ovd-${sel}${i}`)} /><button aria-label="Remove overlay" className="px-1 text-bad" onClick={() => apply((n) => { n.scenes[si].textOverlays.splice(i, 1); })}>✕</button></div>)}</div>
            </div>
          ) : <p className="text-sm text-mute">Select a scene on the timeline.</p>}
          <hr className="my-4 border-line" />
          <div className="space-y-3"><div className="text-xs font-semibold uppercase tracking-wide text-mute">Video settings</div>
            <Field label="Aspect ratio / resolution"><Select value={`${tl.width}x${tl.height}`} onChange={(e) => apply((n) => { const [w, h] = e.target.value.split("x").map(Number); n.width = w; n.height = h; n.aspect = w > h ? "16:9" : w < h ? "9:16" : "1:1"; })}>{!RES[`${tl.width}x${tl.height}`] && <option value={`${tl.width}x${tl.height}`}>{tl.width}×{tl.height}</option>}{Object.entries(RES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <div className="grid grid-cols-2 gap-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={tl.intro?.enabled !== false} onChange={(e) => apply((n) => { n.intro.enabled = e.target.checked; })} /> Intro card</label><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={tl.outro?.enabled !== false} onChange={(e) => apply((n) => { n.outro.enabled = e.target.checked; })} /> Outro card</label></div>
            <Field label="Intro title"><Input value={tl.intro?.title || ""} onChange={(e) => apply((n) => { n.intro.title = e.target.value; }, "intro-t")} /></Field><Field label="Outro title"><Input value={tl.outro?.title || ""} onChange={(e) => apply((n) => { n.outro.title = e.target.value; }, "outro-t")} /></Field>
            <Field label="Background music"><Select value={tl.audio.music?.assetId || ""} onChange={(e) => apply((n) => { n.audio.music = { ...(n.audio.music || { volume: 0.18 }), assetId: e.target.value || null }; })}><option value="">None</option>{assetList.filter((a) => a.kind === "music" || a.kind === "audio" && !a.sceneId).map((a) => <option key={a.id} value={a.id}>{a.name.slice(0, 40)}</option>)}</Select></Field>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={tl.subtitles?.enabled !== false} onChange={(e) => apply((n) => { n.subtitles.enabled = e.target.checked; })} /> Burn in subtitles <Link href="/subtitles" className="ml-auto text-accent2 hover:underline">Subtitle studio</Link></label>
          </div>
        </div>
      </div>
      {/* timeline */}
      <div className="h-[290px] shrink-0 overflow-auto border-t border-line bg-bg" onClick={() => {}}>
        <div style={{ width: W + 112 }}>
          <div className="sticky top-0 z-20 flex border-b border-line bg-panel"><div className="sticky left-0 z-10 w-28 shrink-0 border-r border-line bg-panel" />
            <div className="relative h-6 cursor-pointer" style={{ width: W }} onClick={(e) => { const x = e.clientX - e.currentTarget.getBoundingClientRect().left; setPlaying(false); setT(Math.max(0, Math.min(total, x / pps))); }}>
              {ticks.map((s) => <div key={s} className="absolute top-0 h-full border-l border-line pl-1 text-[10px] text-mute" style={{ left: s * pps }}>{fmtTime(s)}</div>)}</div></div>
          <div className="relative">
            <div className="pointer-events-none absolute bottom-0 top-0 z-30 w-px bg-red-400" style={{ left: 112 + t * pps }}><div className="-ml-1.5 h-3 w-3 rounded-b bg-red-400" /></div>
            <RowBase W={W} label="Video">{tl.scenes.map((s, i) => s.visual.type === "video" && <div key={s.id} onClick={() => { setSel(s.id); setT(offs[i]); setPlaying(false); }} className={cx("absolute top-1 h-7 cursor-pointer truncate rounded bg-[#2f6b45]/80 px-1.5 text-[11px] leading-7", sel === s.id && "ring-2 ring-white")} style={blk(s, i)}>{s.title}</div>)}</RowBase>
            <RowBase W={W} label="Scenes · Images">{tl.scenes.map((s, i) => (
              <div key={s.id} draggable onDragStart={() => (dnd.current = i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (dnd.current !== null) reorder(dnd.current, i); dnd.current = null; }} onClick={() => { setSel(s.id); setT(offs[i]); setPlaying(false); }} title="Drag to reorder · drag the right edge to change duration"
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
    </div>
  );
}
export default function Page() { return <NeedProject><Suspense><Inner /></Suspense></NeedProject>; }
