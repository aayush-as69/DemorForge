"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, useLoad, ago } from "@/components/api";
import { useApp } from "@/components/shell";
import { LayoutGrid, List } from "lucide-react";
import { Btn, Card, Badge, Empty, Input, Select, ErrorBox, PageHead, Skeleton, useToast, cx } from "@/components/ui";
import { ConfirmDialog, EditProjectDialog, ProjectMenu, ProjectThumb, projectStatus } from "@/components/project-parts";

function Inner() {
  const router = useRouter(); const sp = useSearchParams(); const toast = useToast();
  const { setProjectId, reloadProjects, openImport } = useApp();
  const [q, setQ] = useState(""); const [source, setSource] = useState(""); const [sort, setSort] = useState("updated");
  const opened = useRef(false);
  const [view, setView] = useState(() => { try { return localStorage.getItem("df_proj_view") || "grid"; } catch { return "grid"; } });
  const [confirmDel, setConfirmDel] = useState(null); const [editing, setEditing] = useState(null);
  const setViewMode = (v) => { setView(v); try { localStorage.setItem("df_proj_view", v); } catch { /* storage unavailable */ } };
  const { data, loading, error, reload } = useLoad(() => api(`/projects?q=${encodeURIComponent(q)}&source=${source}&sort=${sort}&order=${sort === "name" ? "asc" : "desc"}`), [q, source, sort]);
  // Deep link from the dashboard: /projects?new=1 opens the create dialog once.
  useEffect(() => { if (sp.get("new") === "1" && !opened.current) { opened.current = true; openImport(); router.replace("/projects"); } }, [sp, openImport, router]);
  const open = (p, to = "/analyzer") => { setProjectId(p.id); router.push(to); };
  const del = async (p) => { await api(`/projects/${p.id}`, { method: "DELETE" }); toast("Project deleted"); reload(); reloadProjects(); };
  return (
    <div className="mx-auto max-w-6xl">
      <PageHead title="Projects" sub="Import a project, then analyze it, script it, voice it and render it."><Btn variant="primary" onClick={openImport}>+ New project</Btn></PageHead>
      <div className="mb-4 flex flex-wrap gap-2">
        <Input className="!w-64" placeholder="Search projects…" aria-label="Search projects" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="!w-40" aria-label="Filter by source" value={source} onChange={(e) => setSource(e.target.value)}><option value="">All sources</option><option value="github">GitHub</option><option value="website">Website</option><option value="manual">Manual</option></Select>
        <Select className="!w-44" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}><option value="updated">Recently updated</option><option value="created">Newest</option><option value="name">Name A–Z</option></Select>
        <div role="group" aria-label="View" className="ml-auto flex overflow-hidden rounded-[7px] border border-line2">{[["grid", LayoutGrid, "Grid view"], ["list", List, "List view"]].map(([k, Icon, label]) => <button key={k} type="button" aria-label={label} aria-pressed={view === k} title={label} onClick={() => setViewMode(k)} className={cx("grid h-[34px] w-9 place-items-center transition", view === k ? "bg-violet-soft text-accent" : "text-mute hover:text-white")}><Icon size={15} /></button>)}</div>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <div className="grid gap-3 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div> :
        data?.projects.length === 0 ? <Empty title={q || source ? "No matching projects" : "No projects yet"} hint="Import a GitHub repository or a deployed site to get started."><Btn variant="primary" onClick={openImport}>+ New project</Btn></Empty> :
        <div className={view === "grid" ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-3" : "space-y-2"}>{data?.projects.map((p) => {
          const st = projectStatus(p); const menu = <ProjectMenu project={p} onOpen={() => open(p)} onEdit={() => setEditing(p)} onDelete={() => setConfirmDel(p)} />;
          const meta = `${p.counts?.assets ?? 0} assets · ${p.counts?.scripts ?? 0} scripts · ${p.counts?.drafts ?? 0} drafts · ${p.counts?.exports ?? 0} exports`;
          const dates = <span title={`Created ${new Date(p.createdAt).toLocaleString()}`}>Updated {ago(p.updatedAt)} · created {new Date(p.createdAt).toLocaleDateString()}</span>;
          return view === "grid" ? (
            <Card key={p.id} className="flex flex-col p-3.5">
              <button type="button" onClick={() => open(p)} className="text-left" aria-label={`Open ${p.name}`}><ProjectThumb project={p} className="h-28 w-full" /></button>
              <div className="mt-3 flex items-start justify-between gap-2"><div className="min-w-0"><h3 className="truncate font-semibold">{p.name}</h3><p className="mt-0.5 line-clamp-2 min-h-[2.5rem] text-sm text-mute">{p.description || "No description"}</p></div>{menu}</div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5"><Badge tone={st.tone}>{st.label}</Badge><Badge>{p.sourceType}</Badge>{(p.context?.frameworks || []).slice(0, 2).map((f) => <Badge key={f}>{f}</Badge>)}</div>
              <div className="mt-3 border-t border-line pt-2.5 text-[11px] leading-relaxed text-mute"><div>{meta}</div><div className="text-dim">{dates}</div></div>
              <div className="mt-3 flex gap-1.5"><Btn size="sm" onClick={() => open(p, "/editor")}>Editor</Btn><Btn size="sm" variant="primary" onClick={() => open(p)}>Open</Btn></div>
            </Card>
          ) : (
            <Card key={p.id} className="flex items-center gap-3 p-2.5">
              <ProjectThumb project={p} className="h-12 w-16" />
              <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h3 className="truncate text-sm font-semibold">{p.name}</h3><Badge tone={st.tone}>{st.label}</Badge><Badge>{p.sourceType}</Badge></div><p className="truncate text-xs text-mute">{p.description || "No description"}</p><p className="truncate text-[11px] text-dim">{meta} · {dates}</p></div>
              <div className="hidden gap-1.5 sm:flex"><Btn size="sm" onClick={() => open(p, "/editor")}>Editor</Btn><Btn size="sm" variant="primary" onClick={() => open(p)}>Open</Btn></div>{menu}
            </Card>
          );
        })}</div>}
      {confirmDel && <ConfirmDialog title={`Delete “${confirmDel.name}”?`} description="This removes the project and all of its scripts, assets, drafts and exports. This cannot be undone." onConfirm={() => del(confirmDel)} onClose={() => setConfirmDel(null)} />}
      {editing && <EditProjectDialog project={editing} onSaved={() => { toast("Project updated"); reload(); reloadProjects(); }} onClose={() => setEditing(null)} />}
    </div>
  );
}
export default function Projects() { return <Suspense><Inner /></Suspense>; }
