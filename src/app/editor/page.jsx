"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api, useLoad } from "@/components/api";
import { useApp, NeedProject } from "@/components/shell";
import { Btn, Badge, Field, Select, Notice, ErrorBox, Empty, Spinner, statusTone, useToast } from "@/components/ui";
import { Preview } from "@/components/editor/preview";
import { SceneInspector, VideoSettings } from "@/components/editor/scene-inspector";
import { useConfirm } from "@/components/project-parts";
import { MediaLibrary } from "@/components/editor/media-library";
import { TimelinePanel } from "@/components/editor/timeline-panel";
import { useEditorHistory } from "@/hooks/use-editor-history";
import { useEditorPlayback } from "@/hooks/use-editor-playback";
import { useEditorSave } from "@/hooks/use-editor-save";
import { PPS_DEFAULT, RES, offsetsOf, reorderScenes, setSceneVisual, splitError, splitScene, totalOf } from "@/lib/timeline";

function Inner() {
  const { project } = useApp(); const toast = useToast(); const sp = useSearchParams();
  const drafts = useLoad(() => api(`/projects/${project.id}/drafts`), [project.id]);
  const scripts = useLoad(() => api(`/projects/${project.id}/scripts`), [project.id]);
  const [didSel, setDid] = useState(sp.get("draft"));
  const did = didSel || drafts.data?.drafts?.[0]?.id || null;
  const full = useLoad(() => (did ? api(`/drafts/${did}`) : Promise.resolve(null)), [did]);
  const [draft, setDraft] = useState(null);
  const [sel, setSel] = useState(null);
  const [pps, setPps] = useState(PPS_DEFAULT);
  const [creating, setCreating] = useState({ scriptId: "", resolution: "1920x1080", busy: false });

  const h = useEditorHistory();
  const [ask, confirmDialog] = useConfirm();
  const { tl, apply, dirty } = h;
  const total = totalOf(tl);
  const pb = useEditorPlayback({ total, undo: h.undo, redo: h.redo });
  const { err, setErr, saving, save, approve } = useEditorSave({
    did, tl, dirty, toast,
    onSaved: (d) => { setDraft(d); h.setDirty(false); drafts.reload(true); },
    onApproved: (d) => setDraft(d),
  });

  // Loads the fetched draft into the editable timeline (and resets undo history) whenever a new draft/version arrives.
  const { load } = h; const { reset } = pb;
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (full.data) { load(full.data.draft.timeline); setDraft(full.data.draft); setSel(full.data.draft.timeline.scenes[0]?.id || null); reset(); } }, [full.data, load, reset]);
  const assets = useMemo(() => Object.fromEntries((full.data?.assets || []).map((a) => [a.id, a])), [full.data]);
  const assetList = full.data?.assets || [];
  const offs = useMemo(() => (tl ? offsetsOf(tl.scenes) : []), [tl]);
  const scene = tl?.scenes.find((s) => s.id === sel);
  const si = tl ? tl.scenes.findIndex((s) => s.id === sel) : -1;

  const del = () => { if (tl.scenes.length < 2) return toast("A video needs at least one scene", "warn"); apply((n) => { n.scenes.splice(si, 1); }); setSel(tl.scenes[Math.max(0, si - 1)]?.id); };
  const split = () => {
    const at = pb.t - offs[si]; const bad = splitError(at, scene.duration); if (bad) return toast(bad, "warn");
    apply((n) => { splitScene(n, si, at); }); toast("Scene split — regenerate captions in the Subtitles studio");
  };
  const select = (id, at) => { setSel(id); pb.seek(at); };
  const usedIds = useMemo(() => new Set((tl?.scenes || []).flatMap((x) => [x.visual?.assetId, x.voice?.assetId]).filter(Boolean)), [tl]);
  const placeAsset = (a) => { if (si < 0) return; apply((n) => setSceneVisual(n, si, a)); toast(`Placed “${a.name}” on ${scene.title}`); };
  const create = async () => {
    setCreating({ ...creating, busy: true }); setErr("");
    try { const r = await api(`/projects/${project.id}/drafts`, { method: "POST", body: { scriptId: creating.scriptId, resolution: creating.resolution } }); setDid(r.draft.id); drafts.reload(true); toast("Draft created from your approved script, voiceover and footage"); }
    catch (e) { setErr(e.message); } finally { setCreating((c) => ({ ...c, busy: false })); }
  };
  const approvedScripts = (scripts.data?.scripts || []).filter((s) => s.status === "approved");

  if (drafts.loading && !drafts.data) return <div className="grid h-full place-items-center"><Spinner /></div>;
  if (!drafts.data?.drafts.length) return (
    <div className="mx-auto max-w-xl p-6"><Empty title="Create your first video draft" hint="A draft combines your approved script, voiceover audio and the screenshots/recordings assigned to each scene.">
      {approvedScripts.length === 0 ? <div className="space-y-2"><Notice>You need an approved script first.</Notice><Link href="/script"><Btn variant="primary">Open Script Studio</Btn></Link></div> :
        <div className="w-80 space-y-3 text-left"><Field label="Approved script"><Select value={creating.scriptId} onChange={(e) => setCreating({ ...creating, scriptId: e.target.value })}><option value="">Select…</option>{approvedScripts.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</Select></Field>
          <Field label="Aspect ratio / resolution"><Select value={creating.resolution} onChange={(e) => setCreating({ ...creating, resolution: e.target.value })}>{Object.entries(RES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Btn variant="primary" className="w-full" onClick={create} loading={creating.busy} disabled={!creating.scriptId}>Create draft</Btn><ErrorBox error={err} /></div>}</Empty></div>);
  if (!tl) return <div className="grid h-full place-items-center"><Spinner /></div>;

  return (
    <div className="flex h-full flex-col">
      {confirmDialog}
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <Select aria-label="Draft" className="!w-56" value={did || ""} onChange={async (e) => { const v = e.target.value; if (dirty && !(await ask({ title: "Discard unsaved changes?", description: "Switching drafts will lose edits you have not saved.", confirmLabel: "Discard" }))) return; setDid(v); }}>{drafts.data.drafts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        <span className="max-w-[16rem] truncate text-sm font-semibold" title={project.name}>{project.name}</span><Badge tone={statusTone(draft?.status)}>{draft?.status}</Badge><span role="status" className={dirty || saving ? "text-xs text-warn" : "text-xs text-dim"}>{saving ? "Saving…" : dirty ? "Unsaved changes" : "All changes saved"}</span>
        <Btn size="sm" onClick={h.undo} disabled={!h.canUndo} aria-label="Undo">↶ Undo</Btn><Btn size="sm" onClick={h.redo} disabled={!h.canRedo} aria-label="Redo">↷ Redo</Btn>
        <label className="ml-2 flex items-center gap-1 text-xs text-mute">Zoom<input type="range" min={14} max={120} value={pps} onChange={(e) => setPps(Number(e.target.value))} className="w-24 accent-accent" /></label>
        <div className="ml-auto flex items-center gap-2"><ErrorBox error={err} /><Btn size="sm" onClick={save} loading={saving} disabled={!dirty}>Save</Btn><Btn size="sm" variant="primary" onClick={approve}>Approve for export</Btn><Link href="/exports"><Btn size="sm" variant="ok">Export</Btn></Link></div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[230px_minmax(0,1fr)_340px]">
        <aside className="hidden min-h-0 border-r border-line bg-panel lg:block" aria-label="Media library"><MediaLibrary assets={assetList} selectedSceneTitle={scene?.title} usedIds={usedIds} onUse={placeAsset} /></aside>
        <div className="min-h-[260px] min-w-0 bg-bg"><Preview tl={tl} assets={assets} t={pb.t} playing={pb.playing} setT={pb.setT} setPlaying={pb.setPlaying} /></div>
        <div className="max-h-[40vh] overflow-y-auto border-l border-line bg-panel p-3 lg:max-h-none">
          <SceneInspector scene={scene} si={si} sel={sel} apply={apply} assets={assets} assetList={assetList} onSplit={split} onDelete={del} />
          <hr className="my-4 border-line" />
          <VideoSettings tl={tl} apply={apply} assetList={assetList} />
        </div>
      </div>
      <TimelinePanel tl={tl} assets={assets} offs={offs} total={total} pps={pps} t={pb.t} sel={sel} select={select} seek={pb.seek} apply={apply} live={h.live} snapshot={h.snapshot} commit={h.commit} onReorder={(a, b) => apply((n) => reorderScenes(n, a, b))} />
    </div>
  );
}
export default function Page() { return <NeedProject><Suspense><Inner /></Suspense></NeedProject>; }
