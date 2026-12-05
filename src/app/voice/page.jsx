"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, useLoad, fmtTime } from "@/components/api";
import { useApp, NeedProject } from "@/components/shell";
import { Btn, Card, CardHead, Badge, Field, Input, Select, Textarea, Notice, ErrorBox, PageHead, Empty, useToast } from "@/components/ui";

function Inner() {
  const { project } = useApp(); const toast = useToast();
  const cat = useLoad(() => api("/voice/catalog"), []);
  const list = useLoad(() => api(`/projects/${project.id}/scripts`), [project.id]);
  const scripts = (list.data?.scripts || []);
  const [sidSel, setSid] = useState("");
  const sid = scripts.some((x) => x.id === sidSel) ? sidSel : (scripts.find((x) => x.status === "approved") || scripts[0])?.id || "";
  const script = scripts.find((x) => x.id === sid);
  const hist = useLoad(() => (sid ? api(`/scripts/${sid}/voiceovers`) : Promise.resolve({ voiceovers: [] })), [sid]);
  const [cfg, setCfg] = useState({ model: "timbre-v3.0", voice: "Shivani", language: "en-IN", speed: 1 });
  const [busy, setBusy] = useState(""); const [err, setErr] = useState(""); const [results, setResults] = useState([]);
  const audio = useRef(null); const objectUrl = useRef(null);
  const freeUrl = () => { if (objectUrl.current) { URL.revokeObjectURL(objectUrl.current); objectUrl.current = null; } };
  useEffect(() => () => { audio.current?.pause(); freeUrl(); }, []);
  const model = cat.data?.models.find((m) => m.id === cfg.model);
  useEffect(() => { if (model && !model.voices.some((v) => v.name === cfg.voice)) setCfg((c) => ({ ...c, voice: model.voices[0].name, speed: Math.min(model.speed.max, Math.max(model.speed.min, c.speed)) })); }, [model]); // eslint-disable-line
  const play = (url, { revoke = false } = {}) => { if (audio.current) { audio.current.pause(); } freeUrl(); if (revoke) objectUrl.current = url; audio.current = new Audio(url); audio.current.onended = () => { if (revoke) freeUrl(); }; audio.current.play().catch(() => toast("Playback was blocked by the browser", "warn")); };
  const preview = async () => {
    setBusy("preview"); setErr("");
    try { const res = await api("/voice/preview", { method: "POST", body: { ...cfg, text: script?.scenes?.[0]?.narration?.slice(0, 300) || "Welcome to DemoForge, your AI demo video studio." } }); const blob = await res.blob(); play(URL.createObjectURL(blob), { revoke: true }); } catch (e) { setErr(e.message); } finally { setBusy(""); }
  };
  const generate = async (sceneIds) => {
    setBusy(sceneIds ? sceneIds[0] : "all"); setErr("");
    try { const r = await api(`/scripts/${sid}/voiceover`, { method: "POST", body: { ...cfg, sceneIds } }); setResults(r.results); hist.reload(true); const ok = r.results.filter((x) => x.ok).length; toast(`${ok}/${r.results.length} scene(s) generated${r.provider === "mock" ? " (MOCK provider)" : ""}`, ok ? "ok" : "bad"); } catch (e) { setErr(e.message); } finally { setBusy(""); }
  };
  const vos = hist.data?.voiceovers || [];
  const active = Object.fromEntries(vos.filter((v) => v.active).map((v) => [v.sceneId, v]));
  const langs = cat.data?.languages || [];
  return (
    <div className="mx-auto max-w-5xl">
      <PageHead title="Voice Studio" sub="Per-scene narration audio. Generated through the Gnani.ai Text-to-Speech API from your approved script." />
      {cat.data && <div className="mb-4"><Notice tone={cat.data.configured ? "ok" : "warn"}><b>{cat.data.configured ? "Gnani.ai connected." : "MOCK voice provider active."}</b> {cat.data.notice}</Notice></div>}
      <ErrorBox error={err} />
      {!scripts.length ? <Empty title="No script yet" hint="Create and approve a script first."><Link href="/script"><Btn variant="primary">Open Script Studio</Btn></Link></Empty> : (
        <>
          <Card className="my-4"><CardHead title="Voice settings" />
            <div className="grid gap-3 p-4 md:grid-cols-3">
              <Field label="Script"><Select value={sid} onChange={(e) => setSid(e.target.value)}>{scripts.map((x) => <option key={x.id} value={x.id}>{x.title} {x.status === "approved" ? "✓" : "(unapproved)"}</option>)}</Select></Field>
              <Field label="Gnani model"><Select value={cfg.model} onChange={(e) => setCfg({ ...cfg, model: e.target.value })}>{cat.data?.models.map((m) => <option key={m.id} value={m.id}>{m.label} ({m.voices.length} voices)</option>)}</Select></Field>
              <Field label="Voice" hint="Voices are specific to a model."><Select value={cfg.voice} onChange={(e) => setCfg({ ...cfg, voice: e.target.value })}>{model?.voices.map((v) => <option key={v.name} value={v.name}>{v.name} — {v.gender}{v.language ? ` · ${v.language}` : ""}</option>)}</Select></Field>
              <Field label="Language"><Select value={cfg.language} onChange={(e) => setCfg({ ...cfg, language: e.target.value })}>{langs.map((l) => <option key={l.code} value={l.code}>{l.label} ({l.code})</option>)}</Select></Field>
              <Field label={`Speed: ${cfg.speed}×`} hint={model ? `Supported range ${model.speed.min}–${model.speed.max}` : ""}><input type="range" min={model?.speed.min ?? 0.8} max={model?.speed.max ?? 1.2} step={0.05} value={cfg.speed} onChange={(e) => setCfg({ ...cfg, speed: Number(e.target.value) })} className="w-full accent-accent" /></Field>
              <div className="flex items-end gap-2"><Btn onClick={preview} loading={busy === "preview"}>▶ Preview voice</Btn><Btn variant="primary" onClick={() => generate()} loading={busy === "all"} disabled={script?.status !== "approved"}>Generate all scenes</Btn></div>
            </div>
            {script?.status !== "approved" && <div className="px-4 pb-4"><Notice>This script is not approved. <Link className="underline" href="/script">Approve it in Script Studio</Link> to generate narration.</Notice></div>}
          </Card>
          <Card><CardHead title="Scenes" sub="Each scene is synthesized separately and stored as its own audio asset." />
            <div className="divide-y divide-line">{script?.scenes.map((sc, i) => { const v = active[sc.id]; const r = results.find((x) => x.sceneId === sc.id);
              return (
                <div key={sc.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <Badge tone="accent">{i + 1}</Badge><div className="min-w-0 flex-1"><div className="text-sm font-medium">{sc.title}</div><div className="line-clamp-2 text-xs text-mute">{sc.narration}</div>{r && !r.ok && <div className="mt-1 text-xs text-bad">{r.error}</div>}</div>
                  {v ? <><Badge tone={v.isMock ? "warn" : "ok"}>{v.isMock ? "MOCK audio" : "Gnani.ai"}</Badge>{v.stale && <Badge tone="warn">narration changed</Badge>}<span className="text-xs tabular-nums text-mute">{fmtTime(v.durationSec)} · {v.voice}</span><Btn size="sm" onClick={() => play(v.url)}>▶</Btn><a href={`${v.url}?download=1`}><Btn size="sm">Download</Btn></a></> : <Badge>no audio</Badge>}
                  <Btn size="sm" onClick={() => generate([sc.id])} loading={busy === sc.id} disabled={script.status !== "approved"}>{v ? "Regenerate" : "Generate"}</Btn>
                </div>); })}</div></Card>
          <Card className="mt-4"><CardHead title="Generation history" sub={`${vos.length} generation(s)`} />
            {vos.length === 0 ? <p className="p-4 text-sm text-mute">Nothing generated yet.</p> : <div className="max-h-80 divide-y divide-line overflow-y-auto">{vos.map((v) => (
              <div key={v.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs"><Badge tone={v.status === "failed" ? "bad" : v.isMock ? "warn" : "ok"}>{v.status === "failed" ? "failed" : v.isMock ? "mock" : v.provider}</Badge><span>{v.voice} · {v.language} · {v.speed}×</span><span className="flex-1 truncate text-mute">{v.error || v.text}</span>{v.active && <Badge tone="accent">active</Badge>}
                {v.url && <Btn size="sm" variant="ghost" onClick={() => play(v.url)}>▶</Btn>}{v.status === "completed" && !v.active && <Btn size="sm" variant="ghost" onClick={async () => { await api(`/voiceovers/${v.id}/activate`, { method: "PUT" }); hist.reload(true); }}>Use this</Btn>}</div>))}</div>}
          </Card>
          {Object.keys(active).length > 0 && <div className="mt-4"><Link href="/editor"><Btn variant="ok">Voiceover ready → open Video Editor →</Btn></Link></div>}
        </>)}
    </div>
  );
}
export default function Page() { return <NeedProject><Inner /></NeedProject>; }
