"use client";
import { useState } from "react";
import { api, useLoad, fmtBytes, fmtTime } from "@/components/api";
import { useApp, NeedProject } from "@/components/shell";
import { useConfirm } from "@/components/project-parts";
import { Btn, Card, CardHead, Badge, Field, Select, Input, ErrorBox, PageHead, Empty, useToast } from "@/components/ui";

const KINDS = [["screenshot", "Application screenshot"], ["recording", "Screen recording"], ["logo", "Logo"], ["image", "Image"], ["mockup", "Product mockup"], ["background", "Background"], ["diagram", "Architecture diagram"], ["overlay", "Overlay graphic"], ["music", "Background music"], ["audio", "Audio"]];

function Inner() {
  const { project, reloadProjects } = useApp(); const toast = useToast();
  const [ask, confirmDialog] = useConfirm();
  const [kind, setKind] = useState(""); const [upKind, setUpKind] = useState("screenshot"); const [sceneId, setSceneId] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const assets = useLoad(() => api(`/projects/${project.id}/assets${kind ? `?kind=${kind}` : ""}`), [project.id, kind]);
  const scripts = useLoad(() => api(`/projects/${project.id}/scripts`), [project.id]);
  const scenes = scripts.data?.scripts?.[0]?.scenes || [];
  const onFiles = async (files) => {
    setBusy(true); setErr("");
    for (const f of files) { try { const form = new FormData(); form.set("file", f); form.set("kind", upKind); form.set("name", f.name); if (sceneId) form.set("sceneId", sceneId); await api(`/projects/${project.id}/assets`, { method: "POST", form }); toast(`Uploaded ${f.name}`); } catch (e) { setErr(`${f.name}: ${e.message}`); } }
    setBusy(false); assets.reload(true);
  };
  const del = async (a) => { if (!(await ask({ title: `Delete “${a.name}”?`, description: "The file is removed from this project. Scenes using it fall back to a text card.", confirmLabel: "Delete" }))) return; await api(`/assets/${a.id}`, { method: "DELETE" }); toast("Asset deleted"); assets.reload(true); };
  const assign = async (a, sid) => { await api(`/assets/${a.id}`, { method: "PUT", body: { sceneId: sid || null } }); assets.reload(true); };
  const setLogo = async (a) => { await api(`/projects/${project.id}`, { method: "PUT", body: { branding: { name: project.branding?.name || project.name, logoAssetId: a.id } } }); reloadProjects(); toast("Logo set as project branding (watermark in renders)"); };
  const [qs, setQs] = useState("");
  const list = (assets.data?.assets || []).filter((a) => a.name.toLowerCase().includes(qs.trim().toLowerCase()));
  return (
    <div className="mx-auto max-w-6xl">
      {confirmDialog}
      <PageHead title="Visual Assets" sub="Screenshots, recordings, logos, backgrounds and diagrams. Assign assets to scenes; framing, zoom and pan are set per scene in the Video Editor." />
      <Card className="mb-4"><CardHead title="Upload" sub="Files are verified by content (not extension). Images ≤ 25 MB, audio ≤ 150 MB, video up to the server limit." />
        <div className="grid gap-3 p-4 md:grid-cols-4"><Field label="Asset type"><Select value={upKind} onChange={(e) => setUpKind(e.target.value)}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Assign to scene (optional)"><Select value={sceneId} onChange={(e) => setSceneId(e.target.value)}><option value="">Unassigned</option>{scenes.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title}</option>)}</Select></Field>
          <Field label="Files" className="md:col-span-2"><Input type="file" multiple onChange={(e) => e.target.files?.length && onFiles([...e.target.files])} disabled={busy} accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,audio/wav,audio/mpeg,audio/ogg,audio/mp4" /></Field></div>
        <div className="px-4 pb-4"><ErrorBox error={err} /></div></Card>
      <div className="mb-3"><Input className="!w-64" aria-label="Search assets" placeholder="Search assets by name…" value={qs} onChange={(e) => setQs(e.target.value)} /></div>
      <div className="mb-3 flex flex-wrap gap-1.5"><button onClick={() => setKind("")} className={`rounded-full border px-3 py-1 text-xs ${!kind ? "border-accent bg-panel2" : "border-line text-mute"}`}>All</button>{[...KINDS, ["export", "Exports"]].map(([k, l]) => <button key={k} onClick={() => setKind(k)} className={`rounded-full border px-3 py-1 text-xs ${kind === k ? "border-accent bg-panel2" : "border-line text-mute"}`}>{l}</button>)}</div>
      {assets.loading && !assets.data ? null : !list.length ? <Empty title={qs ? "No assets match your search" : "No assets"} hint={qs ? "Try a different name, or clear the search." : "Upload screenshots or recordings, or capture them with the browser agent."} /> :
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">{list.map((a) => (
          <Card key={a.id} className="overflow-hidden">
            <div className="grid aspect-video place-items-center bg-black">{a.mime.startsWith("image") ? <img src={a.url} alt={a.name} className="h-full w-full object-contain" /> : a.mime.startsWith("video") ? <video src={a.url} controls preload="metadata" className="h-full w-full" /> : <audio src={a.url} controls className="w-11/12" />}</div>
            <div className="space-y-1.5 p-2.5 text-xs"><div className="flex items-center gap-1"><span className="flex-1 truncate font-medium" title={a.name}>{a.name}</span><Badge>{a.kind}</Badge></div>
              <div className="text-mute">{fmtBytes(a.size)}{a.width ? ` · ${a.width}×${a.height}` : ""}{a.durationSec ? ` · ${fmtTime(a.durationSec)}` : ""}{a.meta?.isMock ? " · mock audio" : ""}</div>
              {a.kind !== "audio" && a.kind !== "export" && <Select aria-label="Scene" className="!py-1 !text-xs" value={a.sceneId || ""} onChange={(e) => assign(a, e.target.value)}><option value="">Unassigned</option>{scenes.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title}</option>)}</Select>}
              <div className="flex gap-1.5">{a.kind === "logo" && <Btn size="sm" onClick={() => setLogo(a)}>Use as logo</Btn>}<a href={`${a.url}?download=1`}><Btn size="sm" variant="ghost">Download</Btn></a><Btn size="sm" variant="danger" onClick={() => del(a)}>Delete</Btn></div></div></Card>))}</div>}
    </div>
  );
}
export default function Page() { return <NeedProject><Inner /></NeedProject>; }
