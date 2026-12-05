"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, useLoad } from "@/components/api";
import { useApp, NeedProject } from "@/components/shell";
import { Btn, Card, CardHead, Field, Input, Select, Notice, ErrorBox, PageHead, Empty, useToast } from "@/components/ui";

const FONTS = ["DejaVu Sans", "DejaVu Serif", "DejaVu Sans Mono"];

function Inner() {
  const { project } = useApp(); const toast = useToast();
  const drafts = useLoad(() => api(`/projects/${project.id}/drafts`), [project.id]);
  const [didSel, setDid] = useState("");
  const did = didSel || drafts.data?.drafts?.[0]?.id || "";
  const full = useLoad(() => (did ? api(`/drafts/${did}`) : Promise.resolve(null)), [did]);
  const [tl, setTl] = useState(null); const [busy, setBusy] = useState(""); const [err, setErr] = useState(""); const [dirty, setDirty] = useState(false); const [pv, setPv] = useState(0);
  // Copies the fetched timeline into editable local state whenever a different draft/version loads.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (full.data) { setTl(JSON.parse(JSON.stringify(full.data.draft.timeline))); setDirty(false); } }, [full.data]);
  const st = tl?.subtitles; const set = (k, v) => { setTl({ ...tl, subtitles: { ...st, [k]: v } }); setDirty(true); };
  const caps = st?.captions || [];
  const setCap = (id, patch) => set("captions", caps.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const act = async (n, fn) => { setBusy(n); setErr(""); try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(""); } };
  const save = () => act("save", async () => { await api(`/drafts/${did}`, { method: "PUT", body: { timeline: tl } }); setDirty(false); toast("Subtitles saved"); });
  const gen = () => act("gen", async () => { if (dirty) await api(`/drafts/${did}`, { method: "PUT", body: { timeline: tl } }); const r = await api(`/drafts/${did}/subtitles/generate`, { method: "POST", body: { maxChars: st.maxChars || 42 } }); setTl(r.draft.timeline); setDirty(false); toast("Captions regenerated from narration + voiceover duration"); });
  const cur = caps[Math.min(pv, caps.length - 1)];
  const hw = (st?.highlightWords || []).map((w) => w.toLowerCase());
  return (
    <div className="mx-auto max-w-5xl">
      <PageHead title="Subtitle Studio" sub="Captions are aligned to your narration across the measured duration of each scene's voiceover. Timings are estimates — edit them freely."><Btn onClick={gen} loading={busy === "gen"} disabled={!tl}>Regenerate captions</Btn>
        {did && <a href={`/api/drafts/${did}/srt`}><Btn>Export SRT</Btn></a>}<Btn variant="primary" onClick={save} loading={busy === "save"} disabled={!dirty}>Save</Btn></PageHead>
      {!drafts.data?.drafts.length ? <Empty title="No video draft yet" hint="Create a draft in the Video Editor first."><Link href="/editor"><Btn variant="primary">Open Video Editor</Btn></Link></Empty> : !tl ? null : <>
        <ErrorBox error={err} />
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <div className="space-y-4">
            <Card><CardHead title="Preview" sub="Approximation of the burned-in style" />
              <div className="p-4"><div className="relative mx-auto aspect-video max-w-xl overflow-hidden rounded-md bg-gradient-to-br from-slate-800 to-slate-950">
                {cur && <div className={`absolute left-1/2 max-w-[90%] -translate-x-1/2 rounded px-3 py-1 text-center font-bold ${st.position === "top" ? "top-[6%]" : st.position === "middle" ? "top-1/2 -translate-y-1/2" : st.position === "safe-bottom" ? "bottom-[20%]" : "bottom-[7%]"} ${st.box ? "bg-black/75" : "[text-shadow:0_1px_4px_#000]"}`} style={{ color: st.color, fontFamily: st.font, fontSize: `${Math.max(10, st.size * 330)}px` }}>{cur.text.split(/(\s+)/).map((w, i) => <span key={i} style={hw.includes(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")) ? { color: st.highlightColor } : undefined}>{w}</span>)}</div>}
              </div>{caps.length > 0 && <input aria-label="Preview caption" type="range" min={0} max={caps.length - 1} value={pv} onChange={(e) => setPv(Number(e.target.value))} className="mx-auto mt-2 block w-full max-w-xl accent-accent" />}</div></Card>
            <Card><CardHead title={`Captions (${caps.length})`} sub="Times are relative to the start of each scene (seconds)." />
              {!caps.length ? <p className="p-4 text-sm text-mute">No captions yet. Click “Regenerate captions”.</p> : <div className="max-h-[480px] divide-y divide-line overflow-y-auto">{tl.scenes.map((s, si) => { const sc = caps.filter((c) => c.sceneId === s.id); return sc.length > 0 && <div key={s.id} className="p-3"><div className="mb-1.5 text-xs font-medium text-mute">Scene {si + 1}: {s.title} <span className="font-normal">({s.duration}s)</span></div>{sc.map((c) => <div key={c.id} className="mb-1.5 grid grid-cols-[1fr_64px_64px_auto] gap-1.5"><Input aria-label="Caption text" value={c.text} onChange={(e) => setCap(c.id, { text: e.target.value })} /><Input aria-label="Start" type="number" step={0.05} min={0} value={c.start} onChange={(e) => setCap(c.id, { start: Number(e.target.value) })} /><Input aria-label="End" type="number" step={0.05} min={0} value={c.end} onChange={(e) => setCap(c.id, { end: Number(e.target.value) })} /><button aria-label="Delete caption" className="px-1 text-bad" onClick={() => set("captions", caps.filter((x) => x.id !== c.id))}>✕</button></div>)}</div>; })}</div>}</Card>
          </div>
          <Card className="h-fit"><CardHead title="Style" />
            <div className="space-y-3 p-4">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={st.enabled !== false} onChange={(e) => set("enabled", e.target.checked)} /> Burn subtitles into video</label>
              <Field label="Font"><Select value={st.font} onChange={(e) => set("font", e.target.value)}>{FONTS.map((f) => <option key={f}>{f}</option>)}</Select></Field>
              <Field label={`Size: ${(st.size * 100).toFixed(1)}% of frame height`}><input type="range" min={0.025} max={0.08} step={0.0025} value={st.size} onChange={(e) => set("size", Number(e.target.value))} className="w-full accent-accent" /></Field>
              <Field label="Position"><Select value={st.position} onChange={(e) => set("position", e.target.value)}><option value="bottom">Bottom</option><option value="safe-bottom">Bottom (safe area for Reels/Shorts)</option><option value="middle">Middle</option><option value="top">Top</option></Select></Field>
              <Field label={`Max characters per caption: ${st.maxChars || 42}`}><input type="range" min={14} max={70} value={st.maxChars || 42} onChange={(e) => set("maxChars", Number(e.target.value))} className="w-full accent-accent" /></Field>
              <div className="grid grid-cols-2 gap-2"><Field label="Text colour"><Input type="color" value={st.color || "#ffffff"} onChange={(e) => set("color", e.target.value)} className="!h-9 !p-1" /></Field><Field label="Highlight colour"><Input type="color" value={st.highlightColor || "#a5b4fc"} onChange={(e) => set("highlightColor", e.target.value)} className="!h-9 !p-1" /></Field></div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!st.box} onChange={(e) => set("box", e.target.checked)} /> Background box</label>
              <Field label="Highlight important words" hint="Comma-separated; matched case-insensitively"><Input value={(st.highlightWords || []).join(", ")} onChange={(e) => set("highlightWords", e.target.value.split(",").map((s) => s.trim()).filter(Boolean))} placeholder="approval, audit, real-time" /></Field>
              <Notice tone="info">After changing “max characters” click Regenerate captions to re-chunk the text.</Notice>
            </div></Card>
        </div></>}
    </div>
  );
}
export default function Page() { return <NeedProject><Inner /></NeedProject>; }
