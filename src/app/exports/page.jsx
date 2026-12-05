"use client";
import { useState } from "react";
import Link from "next/link";
import { api, useLoad, fmtTime, fmtBytes, ago } from "@/components/api";
import { useApp, NeedProject } from "@/components/shell";
import { Btn, Card, CardHead, Badge, Field, Input, Select, Textarea, Notice, ErrorBox, PageHead, Empty, statusTone, useToast } from "@/components/ui";

function Inner() {
  const { project } = useApp(); const toast = useToast();
  const drafts = useLoad(() => api(`/projects/${project.id}/drafts`), [project.id]);
  const plats = useLoad(() => api("/platforms"), []);
  const [didSel, setDid] = useState("");
  const did = didSel || drafts.data?.drafts?.[0]?.id || "";
  const draft = drafts.data?.drafts.find((d) => d.id === did);
  const vers = useLoad(() => (did ? api(`/drafts/${did}/versions`) : Promise.resolve({ versions: [] })), [did]);
  const jobs = useLoad(() => api(`/jobs?type=render&projectId=${project.id}`), [project.id], { poll: (d) => (d?.jobs?.some((j) => ["queued", "running"].includes(j.status)) ? 1500 : 6000) });
  const [pick, setPick] = useState({ youtube: true, linkedin: true, reels: true }); const [custom, setCustom] = useState({ width: 1280, height: 720 });
  const [master, setMaster] = useState(true); const [res, setRes] = useState("1920x1080"); const [renderSel, setRenderSel] = useState({});
  const [edit, setEdit] = useState(null); const [busy, setBusy] = useState(""); const [err, setErr] = useState(""); const [play, setPlay] = useState(null);
  const act = async (n, fn) => { setBusy(n); setErr(""); try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(""); } };
  const full = useLoad(() => (did ? api(`/drafts/${did}`) : Promise.resolve(null)), [did, drafts.data]);
  const dStatus = full.data?.draft.status;
  const adapt = () => act("adapt", async () => { const platforms = Object.keys(pick).filter((k) => pick[k]); if (!platforms.length) throw new Error("Select at least one platform"); await api(`/drafts/${did}/versions`, { method: "POST", body: { platforms, custom: pick.custom ? custom : undefined } }); await vers.reload(true); toast("Platform versions prepared — review and edit them below"); });
  const approveDraft = () => act("approve", async () => { await api(`/drafts/${did}/approve`, { method: "POST" }); await full.reload(true); drafts.reload(true); toast("Draft approved"); });
  const render = () => act("render", async () => { const ids = Object.keys(renderSel).filter((k) => renderSel[k]); const r = await api("/exports", { method: "POST", body: { draftId: did, versionIds: ids, master, resolution: res } }); jobs.reload(true); toast(`${r.jobs.length} render job(s) queued`); });
  const approveVersion = (id) => act("vapprove", async () => { await api(`/versions/${id}`, { method: "PUT", body: { status: "approved" } }); await vers.reload(true); toast("Version approved for export"); });
  const saveVersion = () => act("savev", async () => { await api(`/versions/${edit.id}`, { method: "PUT", body: { timeline: edit.timeline } }); setEdit(null); vers.reload(true); toast("Version saved"); });
  const editScene = (i, patch) => setEdit({ ...edit, timeline: { ...edit.timeline, scenes: edit.timeline.scenes.map((s, j) => (j === i ? { ...s, ...patch } : s)) } });
  const jl = jobs.data?.jobs || [];
  const vl = vers.data?.versions || [];
  return (
    <div className="mx-auto max-w-5xl">
      <PageHead title="Exports" sub="Create and approve one master video, adapt it for each platform, then render real MP4s with FFmpeg. A video is only listed as exported once rendering has completed." />
      {!drafts.data?.drafts.length ? <Empty title="No video draft yet" hint="Build a draft in the Video Editor first."><Link href="/editor"><Btn variant="primary">Open Video Editor</Btn></Link></Empty> : <>
        <Card className="mb-4"><div className="grid gap-3 p-4 md:grid-cols-[1fr_auto_auto]">
          <Field label="Master video draft"><Select value={did} onChange={(e) => { setDid(e.target.value); setEdit(null); }}>{drafts.data.drafts.map((d) => <option key={d.id} value={d.id}>{d.name} ({Math.round(d.duration)}s, {d.width}×{d.height})</option>)}</Select></Field>
          <div className="flex items-end gap-2"><Badge tone={dStatus === "approved" ? "ok" : "warn"}>{dStatus === "approved" ? "approved" : "not approved"}</Badge></div>
          <div className="flex items-end gap-2"><Link href={`/editor?draft=${did}`}><Btn>Edit</Btn></Link><Btn variant={dStatus === "approved" ? "default" : "primary"} onClick={approveDraft} loading={busy === "approve"} disabled={dStatus === "approved"}>Approve for export</Btn></div></div></Card>
        <ErrorBox error={err} />
        <Card className="my-4"><CardHead title="1 · Target platforms" sub="AI re-plans scene selection, narration length, pacing, framing, captions and on-screen text — it does not just crop." />
          <div className="grid gap-2 p-4 sm:grid-cols-2 md:grid-cols-3">{plats.data?.platforms.map((p) => <label key={p.id} className={`flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm ${pick[p.id] ? "border-accent bg-panel2" : "border-line"}`}><input type="checkbox" className="mt-1" checked={!!pick[p.id]} onChange={(e) => setPick({ ...pick, [p.id]: e.target.checked })} /><span><span className="font-medium">{p.label}</span><br /><span className="text-xs text-mute">{p.id === "custom" ? "custom size" : `${p.width}×${p.height}`}{p.maxSeconds ? ` · ≤${p.maxSeconds}s` : " · full length"}</span></span></label>)}</div>
          {pick.custom && <div className="grid max-w-sm grid-cols-2 gap-3 px-4 pb-4"><Field label="Width"><Input type="number" min={320} max={2160} value={custom.width} onChange={(e) => setCustom({ ...custom, width: Number(e.target.value) })} /></Field><Field label="Height"><Input type="number" min={320} max={2160} value={custom.height} onChange={(e) => setCustom({ ...custom, height: Number(e.target.value) })} /></Field></div>}
          <div className="border-t border-line p-4"><Btn variant="primary" onClick={adapt} loading={busy === "adapt"}>Prepare platform versions</Btn></div></Card>
        <Card className="mb-4"><CardHead title="2 · Review & edit versions" sub={`${vl.length} prepared`} />
          {!vl.length ? <p className="p-4 text-sm text-mute">Nothing prepared yet.</p> : <div className="divide-y divide-line">{vl.map((v) => { const tl = v.timeline; const dur = tl.scenes.reduce((n, s) => n + s.duration, 0) + (tl.intro?.enabled ? tl.intro.seconds : 0) + (tl.outro?.enabled ? tl.outro.seconds : 0);
            return <div key={v.id} className="p-4"><div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-2"><input type="checkbox" checked={!!renderSel[v.id]} onChange={(e) => setRenderSel({ ...renderSel, [v.id]: e.target.checked })} aria-label={`Render ${v.label}`} /><span className="font-medium">{v.label}</span></label><Badge>{v.width}×{v.height}</Badge><Badge>{tl.scenes.length} scenes · ≈{Math.round(dur)}s</Badge><Badge tone="accent">{v.generator}</Badge><Badge tone={v.status === "approved" ? "ok" : "warn"}>{v.status === "approved" ? "approved" : "not approved"}</Badge>
              <Btn size="sm" className="ml-auto" variant={v.status === "approved" ? "default" : "primary"} disabled={v.status === "approved" || dStatus !== "approved"} title={dStatus !== "approved" ? "Approve the master draft first" : undefined} onClick={() => approveVersion(v.id)} loading={busy === "vapprove"}>{v.status === "approved" ? "Approved" : "Approve"}</Btn><Btn size="sm" onClick={() => setEdit(edit?.id === v.id ? null : JSON.parse(JSON.stringify(v)))}>{edit?.id === v.id ? "Close" : "Edit"}</Btn><Btn size="sm" variant="danger" onClick={async () => { await api(`/versions/${v.id}`, { method: "DELETE" }); vers.reload(true); }}>Remove</Btn></div>
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-mute">{(v.notes || []).map((n, i) => <li key={i}>{n}</li>)}</ul>
              {edit?.id === v.id && <div className="mt-3 space-y-2 rounded-md border border-line p-3">{edit.timeline.scenes.map((s, i) => <div key={s.id} className="grid gap-2 md:grid-cols-[1fr_90px_auto]"><Textarea rows={2} aria-label={`Narration ${i + 1}`} value={s.narration} onChange={(e) => editScene(i, { narration: e.target.value, voice: null, voiceStale: true })} /><Input aria-label="Duration" type="number" step={0.1} min={1} value={s.duration} onChange={(e) => editScene(i, { duration: Number(e.target.value) })} /><Btn size="sm" variant="danger" onClick={() => setEdit({ ...edit, timeline: { ...edit.timeline, scenes: edit.timeline.scenes.filter((_, j) => j !== i) } })}>✕</Btn></div>)}
                <p className="text-xs text-mute">Changed narration gets new voiceover audio when the version renders (with the voice you last used).</p><Btn variant="primary" size="sm" onClick={saveVersion} loading={busy === "savev"}>Save version</Btn></div>}</div>; })}</div>}</Card>
        <Card className="mb-4"><CardHead title="3 · Render" />
          <div className="flex flex-wrap items-end gap-4 p-4"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={master} onChange={(e) => setMaster(e.target.checked)} /> Master video</label><Field label="Master resolution"><Select value={res} onChange={(e) => setRes(e.target.value)}>{["1920x1080", "1280x720", "1080x1920", "1080x1080"].map((r) => <option key={r}>{r}</option>)}</Select></Field>
            <Btn variant="primary" onClick={render} loading={busy === "render"} disabled={dStatus !== "approved" || (!master && !Object.values(renderSel).some(Boolean)) || vl.some((x) => renderSel[x.id] && x.status !== "approved")}>Render selected</Btn>{vl.some((x) => renderSel[x.id] && x.status !== "approved") && <span className="text-xs text-warn">Approve the selected platform versions first.</span>}{dStatus !== "approved" && <span className="text-xs text-warn">Approve the draft to enable rendering.</span>}</div></Card></>}
      <Card><CardHead title="Export center" sub="Live render jobs and finished files" />
        {!jl.length ? <p className="p-4 text-sm text-mute">No renders yet.</p> : <div className="divide-y divide-line">{jl.map((j) => (
          <div key={j.id} className="p-4"><div className="flex flex-wrap items-center gap-2"><Badge tone={statusTone(j.status)}>{j.status}</Badge><span className="min-w-0 flex-1 truncate text-sm font-medium">{j.label}</span><span className="text-xs text-mute">{ago(j.createdAt)}</span>
            {["queued", "running"].includes(j.status) && <Btn size="sm" variant="danger" onClick={async () => { await api(`/jobs/${j.id}/cancel`, { method: "POST" }); jobs.reload(true); }}>Cancel</Btn>}
            {["failed", "cancelled"].includes(j.status) && <Btn size="sm" onClick={async () => { await api(`/jobs/${j.id}/retry`, { method: "POST" }); jobs.reload(true); }}>Retry</Btn>}
            {j.status === "completed" && j.result && <><Btn size="sm" onClick={() => setPlay(play === j.id ? null : j.id)}>{play === j.id ? "Close" : "▶ Preview"}</Btn><a href={`${j.result.url}?download=1`}><Btn size="sm" variant="primary">Download MP4</Btn></a></>}
            {["completed", "failed", "cancelled"].includes(j.status) && <Btn size="sm" variant="ghost" onClick={async () => { await api(`/jobs/${j.id}`, { method: "DELETE" }); jobs.reload(true); }} aria-label="Remove job">✕</Btn>}</div>
            {["queued", "running"].includes(j.status) && <div className="mt-2"><div className="h-2 overflow-hidden rounded bg-panel2"><div className="h-full bg-accent transition-all" style={{ width: `${j.progress}%` }} /></div><div className="mt-1 text-xs text-mute">{j.status === "queued" ? "Waiting for a render slot…" : `Rendering ${j.progress}%`}</div></div>}
            {j.error && j.status !== "cancelled" && <div className="mt-2"><ErrorBox error={j.error} /></div>}
            {j.status === "completed" && j.result && <div className="mt-1 flex flex-wrap gap-2 text-xs text-mute"><span>{j.result.width}×{j.result.height}</span><span>{fmtTime(j.result.durationSec)}</span><span>{fmtBytes(j.result.size)}</span><span>H.264 / AAC MP4</span>{j.result.mockVoiceover && <Badge tone="warn">contains MOCK voiceover</Badge>}{j.result.warnings.length > 0 && <Badge tone="warn">{j.result.warnings.length} warning(s)</Badge>}</div>}
            {play === j.id && j.result && <video controls autoPlay src={j.result.url} className="mt-3 max-h-[420px] rounded-md border border-line bg-black" />}
            {(j.status === "failed" || j.status === "running") && j.log && <details className="mt-2"><summary className="cursor-pointer text-xs text-mute">Render log</summary><pre className="mt-1 max-h-40 overflow-auto rounded bg-bg p-2 text-[11px] text-mute">{j.log}</pre></details>}</div>))}</div>}</Card>
    </div>
  );
}
export default function Page() { return <NeedProject><Inner /></NeedProject>; }
