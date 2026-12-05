"use client";
import { useState } from "react";
import { api, useLoad } from "@/components/api";
import { useApp, NeedProject } from "@/components/shell";
import { Btn, Card, Badge, Select, Field, ErrorBox, PageHead, Notice, useToast } from "@/components/ui";

function TemplatePreview({ t }) {
  const c = t.colors;
  return (
    <div className="relative aspect-video overflow-hidden rounded-md border border-line" style={{ background: c.bg, fontFamily: t.font === "DejaVu Serif" ? "serif" : t.font === "DejaVu Sans Mono" ? "monospace" : "sans-serif" }}>
      <div className="absolute left-[8%] top-[34%]"><div className="text-lg font-bold leading-tight" style={{ color: c.fg }}>Project name</div><div className="mt-1 h-0.5 w-10" style={{ background: c.accent }} /><div className="mt-1.5 text-[10px]" style={{ color: c.muted }}>One-line description</div></div>
      <div className="absolute bottom-[7%] left-1/2 -translate-x-1/2 rounded px-2 py-0.5 text-[10px] font-bold" style={{ color: t.caption.color, background: t.caption.box ? "rgba(0,0,0,.7)" : "transparent", textShadow: t.caption.box ? "none" : "0 1px 3px #000" }}>Caption with <span style={{ color: t.caption.highlight }}>highlight</span></div>
    </div>
  );
}

function Inner() {
  const { project, reloadProjects } = useApp(); const toast = useToast();
  const tpl = useLoad(() => api("/templates"), []);
  const drafts = useLoad(() => api(`/projects/${project.id}/drafts`), [project.id]);
  const [did, setDid] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState("");
  const apply = async (t) => {
    setBusy(t.id); setErr("");
    try {
      await api(`/projects/${project.id}`, { method: "PUT", body: { templateId: t.id } });
      if (did) {
        const d = await api(`/drafts/${did}`); const tl = d.draft.timeline;
        tl.templateId = t.id; tl.subtitles = { ...tl.subtitles, font: t.caption.font, size: t.caption.size, position: t.caption.position, box: t.caption.box, color: t.caption.color, highlightColor: t.caption.highlight };
        tl.intro = { ...tl.intro, seconds: t.intro.seconds }; tl.outro = { ...tl.outro, title: t.outro.text, seconds: t.outro.seconds };
        await api(`/drafts/${did}`, { method: "PUT", body: { timeline: tl } });
      }
      reloadProjects(); toast(`Applied “${t.name}”${did ? " to the draft" : " as the project default"}`);
    } catch (e) { setErr(e.message); } finally { setBusy(""); }
  };
  return (
    <div className="mx-auto max-w-6xl">
      <PageHead title="Templates" sub="Typography, colours, transitions, intro/outro, caption style, layout and background. Preview, then apply to a draft or set as the project default." />
      <div className="mb-4 max-w-sm"><Field label="Apply to draft (optional)"><Select value={did} onChange={(e) => setDid(e.target.value)}><option value="">Project default only</option>{drafts.data?.drafts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field></div>
      <ErrorBox error={err} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{tpl.data?.templates.map((t) => (
        <Card key={t.id} className="p-3"><TemplatePreview t={t} />
          <div className="mt-3 flex items-start justify-between gap-2"><div><div className="font-medium">{t.name}</div><p className="mt-0.5 text-xs text-mute">{t.description}</p></div>{project.templateId === t.id && <Badge tone="ok">default</Badge>}</div>
          <div className="mt-2 flex flex-wrap gap-1"><Badge>{t.font}</Badge><Badge>{t.transition === "cut" ? "hard cuts" : "fade transitions"}</Badge><Badge>intro {t.intro.seconds}s</Badge><Badge>captions {t.caption.box ? "boxed" : "outlined"}</Badge></div>
          <div className="mt-2 flex gap-1">{Object.values(t.colors).map((c) => <span key={c} title={c} className="h-4 w-4 rounded-full border border-line" style={{ background: c }} />)}<span className="ml-1 text-[11px] text-mute">{t.background}</span></div>
          <Btn className="mt-3 w-full" variant="primary" size="sm" loading={busy === t.id} onClick={() => apply(t)}>Apply template</Btn></Card>))}</div>
    </div>
  );
}
export default function Page() { return <NeedProject><Inner /></NeedProject>; }
