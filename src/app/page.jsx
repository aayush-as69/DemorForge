"use client";
import Link from "next/link";
import { Layers, FileVideo, AudioLines, Activity, FolderOpen, Plus, ArrowRight, Sparkles, Clock, GitBranch, Globe, LayoutTemplate } from "lucide-react";
import { api, useLoad, ago } from "@/components/api";
import { useApp } from "@/components/shell";
import { ProjectThumb, projectStatus } from "@/components/project-parts";
import { Btn, Card, CardHead, Badge, Empty, Skeleton, PageHead, statusTone, ErrorBox, IconTile, cx } from "@/components/ui";

const TONES = {
  violet: "bg-[#24222e] text-[#b4a6ff]", green: "bg-[#1c2921] text-[#92d7a2]", blue: "bg-[#1c2730] text-[#8fbed8]", amber: "bg-[#2c251a] text-[#dbb776]",
};
const Stat = ({ label, value, note, icon: Icon, tone = "violet" }) => (
  <div className="relative min-h-24 rounded-[11px] border border-[#292b30] bg-panel px-4 pb-3.5 pt-3.5">
    <div className="flex items-center justify-between text-[11px] text-[#92949d]">{label}<span className={cx("grid h-[26px] w-[26px] place-items-center rounded-[7px]", TONES[tone])}><Icon size={14} /></span></div>
    <div className="mt-2 text-[26px] font-semibold leading-tight tracking-[-.05em] tabular-nums">{value}</div>
    {note && <div className="absolute bottom-4 right-4 text-[10px] text-[#777983]">{note}</div>}
  </div>
);
const SourceMark = ({ type }) => <span className={cx("grid h-[21px] w-[21px] shrink-0 place-items-center rounded-md text-[8px] font-bold uppercase", type === "github" ? "bg-[#24252a] text-[#e1e2e7]" : type === "website" ? "bg-[#1f2b2b] text-[#9bdbce]" : "bg-[#282438] text-[#c4b7ff]")}>{(type || "m").slice(0, 2)}</span>;
const FLOW = [["Inspect real source", "Routes, dependencies & visible evidence"], ["Shape your story", "Edit every scene before approving"], ["Capture & narrate", "Real screen footage, scene-level voice"], ["Render & share", "FFmpeg MP4 exports, adapted by platform"]];

export default function Dashboard() {
  const { setProjectId, user } = useApp();
  const { data, loading, error } = useLoad(() => api("/dashboard"), [], { poll: 4000 });
  if (loading && !data) return <div className="mx-auto grid max-w-[1460px] gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>;
  if (error) return <ErrorBox error={error} />;
  const t = data.totals;
  const first = (user?.name || "").split(" ")[0];
  return (
    <div className="mx-auto max-w-[1460px]">
      <PageHead eyebrow="Workspace overview" title={first ? `Good to see you, ${first}.` : "Good to see you."} sub="Turn a working product into a story people remember.">
        <Link href="/projects?new=1"><Btn variant="primary" size="lg"><Plus size={15} />Create a demo</Btn></Link>
      </PageHead>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Projects" value={t.projects} note="in this workspace" icon={Layers} />
        <Stat label="Videos exported" value={t.videos} note="rendered successfully" icon={FileVideo} tone="green" />
        <Stat label="Draft scripts" value={t.drafts} note="awaiting approval" icon={AudioLines} tone="blue" />
        <Stat label="Processing" value={t.processing} note="real FFmpeg jobs" icon={Activity} tone="amber" />
      </div>
      {t.projects === 0 && (
        <Card className="mt-4 p-5">
          <h2 className="text-sm font-semibold">Make your first demo video</h2>
          <p className="mt-1 text-xs text-mute">Four steps from a repository to an MP4. You approve the script before anything is recorded or rendered.</p>
          <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["Create a project", "Import a GitHub repo or a live site.", "/projects?new=1"], ["Review the analysis", "Check the verified features.", "/analyzer"], ["Approve a script", "Edit scenes and narration.", "/script"], ["Edit and export", "Trim on the timeline, render an MP4.", "/editor"]].map(([h, d, href], i) => (
            <li key={h}><Link href={href} className="block h-full rounded-lg border border-line2 p-3 transition hover:border-violet-line hover:bg-[#1b1a22]"><span className="text-[11px] font-semibold text-accent">Step {i + 1}</span><b className="mt-0.5 block text-[13px]">{h}</b><span className="text-[11px] text-mute">{d}</span></Link></li>))}</ol>
        </Card>
      )}
      {data.jobs.length > 0 && (
        <Card className="mt-4"><CardHead title="Processing now" />
          <div className="divide-y divide-line">{data.jobs.map((j) => <div key={j.id} className="flex items-center gap-3 px-4 py-2.5 text-sm"><Badge tone={statusTone(j.status)}>{j.status}</Badge><span className="flex-1 truncate">{j.label}</span><div className="h-1 w-32 overflow-hidden rounded-full bg-[#2a2b30]"><div className="h-full rounded-full bg-accent transition-all" style={{ width: `${j.progress}%` }} /></div><span className="w-9 text-right text-xs tabular-nums text-mute">{j.progress}%</span></div>)}</div></Card>
      )}
      <div className="mt-4 grid gap-3.5 lg:grid-cols-[minmax(0,1.65fr)_minmax(255px,.8fr)]">
        <Card className="min-h-[360px]"><CardHead title="Recent projects" sub="Your latest creative work"><Link href="/projects" className="inline-flex items-center gap-1.5 text-[11px] text-[#b8aaff] hover:text-[#d6ccff]">View all <ArrowRight size={12} /></Link></CardHead>
          {data.recentProjects.length === 0 ? <div className="p-4"><Empty title="Your first project starts here" hint="Import a repository or deployed app. DemoForge will inspect the real implementation before drafting a script."><Link href="/projects?new=1"><Btn variant="primary"><Plus size={14} />Import a project</Btn></Link></Empty></div> :
            <div className="divide-y divide-line px-4">{data.recentProjects.map((p) => (
              <Link key={p.id} href="/analyzer" onClick={() => setProjectId(p.id)} className="flex items-center gap-3 py-3.5 transition hover:opacity-90">
                <ProjectThumb project={p} className="h-10 w-14" />
                <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><SourceMark type={p.sourceType} /><span className="truncate text-[13px] font-semibold">{p.name}</span><Badge tone={projectStatus(p).tone}>{projectStatus(p).label}</Badge></div><div className="mt-0.5 truncate text-[11px] text-[#888a93]">{p.description || p.repoUrl || p.siteUrl || "No description"}</div></div>
                <span className="hidden text-[11px] text-[#898b95] sm:block">{p.counts?.scripts ?? 0} scripts · {p.counts?.drafts ?? 0} drafts · {p.counts?.exports ?? 0} exports</span><span className="text-[11px] text-[#898b95]">{ago(p.updatedAt)}</span>
              </Link>))}</div>}
        </Card>
        <div className="space-y-3.5">
          <div className="hero-card rounded-xl p-[18px]">
            <div className="relative text-[10px] font-bold uppercase tracking-[.11em] text-[#b5a9ff]">From repo to reveal</div>
            <h3 className="relative mb-2 mt-3.5 max-w-[250px] text-lg font-semibold leading-tight tracking-[-.035em]">A better way to show what you built.</h3>
            <p className="relative mb-4 max-w-[270px] text-[11px] leading-relaxed text-[#a0a0aa]">Import a project, review its verified features, and turn real product footage into an edit-ready story.</p>
            <Link href="/projects?new=1" className="relative"><Btn variant="primary" size="sm">Start a project<ArrowRight size={12} /></Btn></Link>
          </div>
          <Card className="p-[18px]">
            <div className="mb-4 flex items-start justify-between"><div><h3 className="text-[13px] font-semibold">Production flow</h3><p className="mt-0.5 text-[11px] text-[#80828c]">Four clear steps, you stay in control</p></div><Sparkles size={15} className="text-[#b5a8ff]" /></div>
            <div className="flex flex-col gap-3.5">{FLOW.map(([h, s], i) => <div key={h} className="flex items-start gap-2.5"><span className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-[7px] border border-[#393740] bg-[#211f29] text-[9px] font-semibold text-[#b8aaff]">{String(i + 1).padStart(2, "0")}</span><div><b className="block text-[11px] font-semibold">{h}</b><span className="mt-0.5 block text-[10px] leading-snug text-[#858791]">{s}</span></div></div>)}</div>
          </Card>
        </div>
      </div>
      <div className="mt-3.5 grid gap-3.5 lg:grid-cols-[minmax(0,1.65fr)_minmax(255px,.8fr)]">
        <div className="space-y-3.5">
          <Card><CardHead title="Recent exports" sub="Render jobs from your workspace"><Link href="/exports" className="inline-flex items-center gap-1.5 text-[11px] text-[#b8aaff] hover:text-[#d6ccff]">Export center <ArrowRight size={12} /></Link></CardHead>
            {data.recentExports.length === 0 ? <p className="p-4 text-xs text-[#8c8e98]">No renders yet. The export center only shows completed FFmpeg outputs and real job states.</p> : <div className="divide-y divide-line">{data.recentExports.map((e) => <Link key={e.id} href="/exports" className="block px-4 py-2.5 text-sm hover:bg-panel2"><div className="truncate">{e.label}</div><div className="text-xs text-mute">{e.projectName} · {ago(e.finishedAt)}</div></Link>)}</div>}</Card>
          <Card><CardHead title="Draft videos" />
            {data.draftVideos.length === 0 ? <p className="p-4 text-xs text-[#8c8e98]">No drafts waiting for approval.</p> : <div className="divide-y divide-line">{data.draftVideos.map((d) => <Link key={d.id} href={`/editor?draft=${d.id}`} className="block px-4 py-2.5 text-sm hover:bg-panel2"><div className="truncate">{d.name}</div><div className="text-xs text-mute">{d.projectName} · edited {ago(d.updatedAt)}</div></Link>)}</div>}</Card>
        </div>
        <Card className="self-start p-[18px]">
          <div className="mb-3 flex items-start justify-between"><div><h3 className="text-[13px] font-semibold">Quick actions</h3><p className="mt-0.5 text-[11px] text-[#80828c]">Pick up where you left off</p></div><Clock size={15} className="text-[#777a84]" /></div>
          {[["Import GitHub project", "Inspect source files and README", GitBranch, "/projects?new=1"], ["Record a website walkthrough", "Capture real screens from a live URL", Globe, "/walkthrough"], ["Browse templates", "Start from a proven story shape", LayoutTemplate, "/templates"]].map(([h, s, Icon, href]) => (
            <Link key={h} href={href} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0 hover:opacity-90"><Icon size={15} className="text-[#b5a8ff]" /><span className="min-w-0 flex-1"><b className="block truncate text-[11px] font-semibold">{h}</b><span className="block truncate text-[10px] text-[#858791]">{s}</span></span><ArrowRight size={13} className="text-[#6a6c76]" /></Link>
          ))}
        </Card>
      </div>
      {data.activity.length > 0 && <Card className="mt-3.5"><CardHead title="Recent activity" /><div className="divide-y divide-line">{data.activity.map((a) => <div key={a.id} className="flex gap-3 px-4 py-2 text-sm"><span className="flex-1">{a.message}</span><span className="text-xs text-mute">{a.projectName} · {ago(a.createdAt)}</span></div>)}</div></Card>}
    </div>
  );
}
