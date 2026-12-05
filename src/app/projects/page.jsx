"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, useLoad, ago } from "@/components/api";
import { useApp } from "@/components/shell";
import { Btn, Card, CardHead, Badge, Empty, Input, Select, ErrorBox, PageHead, Skeleton, useToast } from "@/components/ui";

function Inner() {
  const router = useRouter(); const sp = useSearchParams(); const toast = useToast();
  const { setProjectId, reloadProjects, openImport } = useApp();
  const [q, setQ] = useState(""); const [source, setSource] = useState(""); const [sort, setSort] = useState("updated");
  const opened = useRef(false);
  const { data, loading, error, reload } = useLoad(() => api(`/projects?q=${encodeURIComponent(q)}&source=${source}&sort=${sort}&order=${sort === "name" ? "asc" : "desc"}`), [q, source, sort]);
  // Deep link from the dashboard: /projects?new=1 opens the create dialog once.
  useEffect(() => { if (sp.get("new") === "1" && !opened.current) { opened.current = true; openImport(); router.replace("/projects"); } }, [sp, openImport, router]);
  const open = (p, to = "/analyzer") => { setProjectId(p.id); router.push(to); };
  const del = async (p) => { if (!confirm(`Delete “${p.name}” and all of its files? This cannot be undone.`)) return; try { await api(`/projects/${p.id}`, { method: "DELETE" }); toast("Project deleted"); reload(); reloadProjects(); } catch (e) { toast(e.message, "bad"); } };
  return (
    <div className="mx-auto max-w-6xl">
      <PageHead title="Projects" sub="Import a project, then analyze it, script it, voice it and render it."><Btn variant="primary" onClick={openImport}>+ New project</Btn></PageHead>
      <div className="mb-4 flex flex-wrap gap-2">
        <Input className="!w-64" placeholder="Search projects…" aria-label="Search projects" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="!w-40" aria-label="Filter by source" value={source} onChange={(e) => setSource(e.target.value)}><option value="">All sources</option><option value="github">GitHub</option><option value="website">Website</option><option value="manual">Manual</option></Select>
        <Select className="!w-44" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}><option value="updated">Recently updated</option><option value="created">Newest</option><option value="name">Name A–Z</option></Select>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <div className="grid gap-3 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div> :
        data?.projects.length === 0 ? <Empty title={q || source ? "No matching projects" : "No projects yet"} hint="Import a GitHub repository or a deployed site to get started."><Btn variant="primary" onClick={openImport}>+ New project</Btn></Empty> :
        <div className="grid gap-3 md:grid-cols-2">{data?.projects.map((p) => (
          <Card key={p.id} className="flex flex-col p-4">
            <div className="flex items-start justify-between gap-2"><div className="min-w-0"><h3 className="truncate font-semibold">{p.name}</h3><p className="mt-0.5 line-clamp-2 text-sm text-mute">{p.description || "No description"}</p></div><Badge tone="accent">{p.sourceType}</Badge></div>
            <div className="mt-2 flex flex-wrap gap-1">{(p.context?.frameworks || []).slice(0, 5).map((f) => <Badge key={f}>{f}</Badge>)}{p.analysisMeta?.approvedAt && <Badge tone="ok">analysis approved</Badge>}</div>
            <div className="mt-2 truncate text-xs text-mute">{p.repoUrl || p.siteUrl}</div>
            <div className="mt-auto flex items-center gap-2 pt-3"><span className="text-xs text-mute">{p.counts?.assets ?? 0} assets · {p.counts?.scripts ?? 0} scripts · {p.counts?.drafts ?? 0} drafts · {p.counts?.exports ?? 0} exports · {ago(p.updatedAt)}</span>
              <div className="ml-auto flex gap-1.5"><Btn size="sm" onClick={() => open(p, "/editor")}>Editor</Btn><Btn size="sm" variant="primary" onClick={() => open(p)}>Open</Btn><Btn size="sm" variant="danger" onClick={() => del(p)} aria-label={`Delete ${p.name}`}>Delete</Btn></div></div>
          </Card>))}</div>}
    </div>
  );
}
export default function Projects() { return <Suspense><Inner /></Suspense>; }
