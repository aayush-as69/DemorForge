"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, useLoad } from "@/components/api";
import { useApp, NeedProject } from "@/components/shell";
import { useConfirm } from "@/components/project-parts";
import { Btn, Card, CardHead, Badge, Field, Input, Select, Textarea, Notice, ErrorBox, PageHead, Empty, Skeleton, statusTone, useToast } from "@/components/ui";

const ROLES = ["hook", "problem", "solution", "demonstration", "features", "technology", "impact", "closing"];
const words = (t) => (t.match(/\S+/g) || []).length;

function Inner() {
  const { project } = useApp(); const toast = useToast();
  const [ask, confirmDialog] = useConfirm();
  const opts = useLoad(() => api("/script/options"), []);
  const list = useLoad(() => api(`/projects/${project.id}/scripts`), [project.id]);
  const [selId, setSelId] = useState(null);
  const [edit, setEdit] = useState(null); // unsaved local copy of a script
  const [gen, setGen] = useState({ format: "walkthrough", tone: "professional", targetSeconds: 90 });
  const [busy, setBusy] = useState(""); const [err, setErr] = useState(""); const [warn, setWarn] = useState("");
  const [drag, setDrag] = useState(null);
  const scripts = list.data?.scripts || [];
  const sid = scripts.some((x) => x.id === selId) ? selId : scripts[0]?.id;
  const dirty = !!edit && edit.id === sid;
  const s = dirty ? edit : scripts.find((x) => x.id === sid) || null;
  const act = async (name, fn) => { setBusy(name); setErr(""); try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(""); } };
  const patch = (changes) => setEdit({ ...s, ...changes });
  const mutate = (scenes) => patch({ scenes });
  const upd = (i, k, v) => mutate(s.scenes.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const apply = (r) => { setEdit(null); setSelId(r.script.id); setWarn(r.warning || ""); list.reload(true); };
  const generate = () => act("gen", async () => { const r = await api(`/projects/${project.id}/scripts`, { method: "POST", body: gen }); apply(r); toast("Script generated"); });
  const save = () => act("save", async () => { apply(await api(`/scripts/${s.id}`, { method: "PUT", body: { title: s.title, tone: s.tone, targetSeconds: s.targetSeconds, scenes: s.scenes } })); toast("Saved — approval reset until you approve again"); });
  const approve = () => act("approve", async () => { if (dirty) await api(`/scripts/${s.id}`, { method: "PUT", body: { title: s.title, scenes: s.scenes } }); apply(await api(`/scripts/${s.id}/approve`, { method: "POST" })); toast("Script approved"); });
  const regenAll = async () => { if (dirty && !(await ask({ title: "Regenerate the whole script?", description: "Your unsaved edits will be discarded.", confirmLabel: "Regenerate" }))) return; act("regen", async () => { apply(await api(`/scripts/${s.id}/regenerate`, { method: "POST", body: { tone: s.tone, targetSeconds: Number(s.targetSeconds) } })); toast("Script regenerated"); }); };
  const regenScene = (i) => act(`scene${i}`, async () => { if (dirty) await api(`/scripts/${s.id}`, { method: "PUT", body: { scenes: s.scenes } }); const r = await api(`/scripts/${s.id}/scenes/${s.scenes[i].id}/regenerate`, { method: "POST", body: { instruction: prompt("Optional instruction for this scene (e.g. “shorter, mention the audit log”)") || undefined } }); apply(r); toast("Scene regenerated"); });
  const addScene = () => mutate([...s.scenes, { id: Math.random().toString(36).slice(2, 12), role: "features", title: "New scene", narration: "Describe what the viewer sees.", visual: "", recording: "", duration: 6, transition: "fade", onScreenText: "" }]);
  const total = s?.scenes.reduce((n, x) => n + Number(x.duration || 0), 0) || 0;
  const move = (from, to) => { if (from === null || to < 0 || to >= s.scenes.length || from === to) return; const a = [...s.scenes]; const [m] = a.splice(from, 1); a.splice(to, 0, m); mutate(a); };
  return (
    <div className="mx-auto max-w-5xl">
      {confirmDialog}
      <PageHead title="Script Studio" sub="Scene-by-scene demo scripts grounded in your approved analysis. Nothing is exported until you approve the script." />
      {!project.analysis && <div className="mb-4"><Notice>Analyze the project first. <Link className="underline" href="/analyzer">Open AI Analyzer</Link></Notice></div>}
      <Card className="mb-4"><CardHead title="Generate a new script" />
        <div className="grid gap-3 p-4 md:grid-cols-4">
          <Field label="Video format"><Select value={gen.format} onChange={(e) => setGen({ ...gen, format: e.target.value })}>{opts.data?.formats.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</Select></Field>
          <Field label="Narration tone"><Select value={gen.tone} onChange={(e) => setGen({ ...gen, tone: e.target.value })}>{opts.data?.tones.map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label={`Target duration: ${gen.targetSeconds}s`}><input type="range" min={30} max={300} step={10} value={gen.targetSeconds} onChange={(e) => setGen({ ...gen, targetSeconds: Number(e.target.value) })} className="w-full accent-accent" /></Field>
          <div className="flex items-end"><Btn variant="primary" className="w-full" onClick={generate} loading={busy === "gen"} disabled={!project.analysis}>Generate script</Btn></div>
        </div>
      </Card>
      <ErrorBox error={err} />{warn && <div className="my-3"><Notice>{warn}</Notice></div>}
      {list.loading && !list.data ? <Skeleton className="h-40" /> : !scripts.length ? <Empty title="No scripts yet" hint="Generate your first script above." /> : s && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Select className="!w-72" aria-label="Script" value={sid || ""} onChange={async (e) => { const v = e.target.value; if (dirty && !(await ask({ title: "Discard unsaved edits?", description: "Switching scripts will lose changes you have not saved.", confirmLabel: "Discard" }))) return; setEdit(null); setSelId(v); }}>{scripts.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</Select>
            <Badge tone={statusTone(s.status)}>{s.status}</Badge>{dirty && <Badge tone="warn">unsaved edits</Badge>}<Badge>{s.generator}</Badge>
            <span className="text-xs text-mute">{s.scenes.length} scenes · ≈{Math.round(total)}s (target {s.targetSeconds}s)</span>
            <div className="ml-auto flex gap-2"><Btn onClick={regenAll} loading={busy === "regen"}>Regenerate all</Btn><Btn onClick={save} disabled={!dirty} loading={busy === "save"}>Save</Btn><Btn variant="primary" onClick={approve} loading={busy === "approve"} disabled={s.status === "approved" && !dirty}>{s.status === "approved" && !dirty ? "Approved ✓" : "Approve script"}</Btn></div>
          </div>
          <div className="mb-3 grid gap-3 md:grid-cols-3"><Field label="Title"><Input value={s.title} onChange={(e) => patch({ title: e.target.value })} /></Field>
            <Field label="Tone"><Select value={s.tone} onChange={(e) => patch({ tone: e.target.value })}>{opts.data?.tones.map((t) => <option key={t}>{t}</option>)}</Select></Field>
            <Field label="Target duration (s)"><Input type="number" min={20} max={600} value={s.targetSeconds} onChange={(e) => patch({ targetSeconds: Number(e.target.value) })} /></Field></div>
          <div className="space-y-3">{s.scenes.map((sc, i) => (
            <Card key={sc.id} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { move(drag, i); setDrag(null); }} className={drag === i ? "opacity-50" : ""}>
              <div className="flex items-center gap-2 border-b border-line px-3 py-2"><span className="cursor-grab text-mute" title="Drag to reorder">⠿</span><Badge tone="accent">Scene {i + 1}</Badge>
                <Input aria-label="Scene title" className="!w-60 !py-1" value={sc.title} onChange={(e) => upd(i, "title", e.target.value)} />
                <Select aria-label="Role" className="!w-36 !py-1" value={sc.role} onChange={(e) => upd(i, "role", e.target.value)}>{ROLES.map((r) => <option key={r}>{r}</option>)}</Select>
                <span className="ml-auto text-xs text-mute" title="Speaking time assumes about 150 words per minute">{words(sc.narration)} words · ~{Math.max(1, Math.round(words(sc.narration) / 2.5))}s spoken</span>
                <Btn size="sm" variant="ghost" onClick={() => move(i, i - 1)} aria-label="Move up">↑</Btn><Btn size="sm" variant="ghost" onClick={() => move(i, i + 1)} aria-label="Move down">↓</Btn>
                <Btn size="sm" onClick={() => regenScene(i)} loading={busy === `scene${i}`}>Regenerate</Btn><Btn size="sm" variant="danger" onClick={() => mutate(s.scenes.filter((_, j) => j !== i))}>Delete</Btn></div>
              <div className="grid gap-3 p-3 md:grid-cols-2">
                <Field label="Narration" className="md:col-span-2"><Textarea rows={3} value={sc.narration} onChange={(e) => upd(i, "narration", e.target.value)} /></Field>
                <Field label="Visual instructions"><Textarea rows={2} value={sc.visual} onChange={(e) => upd(i, "visual", e.target.value)} /></Field>
                <Field label="Screen recording instructions"><Textarea rows={2} value={sc.recording} onChange={(e) => upd(i, "recording", e.target.value)} /></Field>
                <div className="grid grid-cols-3 gap-3 md:col-span-2"><Field label="Duration (s)"><Input type="number" min={2} max={120} step={0.5} value={sc.duration} onChange={(e) => upd(i, "duration", Number(e.target.value))} /></Field>
                  <Field label="Transition"><Select value={sc.transition} onChange={(e) => upd(i, "transition", e.target.value)}><option value="fade">fade</option><option value="cut">cut</option></Select></Field>
                  <Field label="On-screen text"><Input value={sc.onScreenText} onChange={(e) => upd(i, "onScreenText", e.target.value)} /></Field></div>
              </div></Card>))}
            <Btn onClick={addScene}>+ Add scene</Btn></div>
          {s.status === "approved" && !dirty && <div className="mt-4"><Link href="/voice"><Btn variant="ok">Script approved → generate voiceover →</Btn></Link></div>}
        </>)}
    </div>
  );
}
export default function Page() { return <NeedProject><Inner /></NeedProject>; }
