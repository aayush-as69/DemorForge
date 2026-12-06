"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, useLoad } from "./api";
import { ImportDialog } from "./import-dialog";
import { ToastProvider, Btn, Spinner, Empty, cx, useToast } from "./ui";
import { LayoutDashboard, FolderKanban, ScanSearch, PenLine, AudioLines, Globe, Wand2, Video, Images, Captions, Clapperboard, LayoutTemplate, Download, Settings, ChevronRight, ChevronDown, Search, Plus, Menu, LogOut, FolderOpen, Activity, UserRound } from "lucide-react";

const NAV = [
  ["Workspace", [["/", "Dashboard", LayoutDashboard], ["/projects", "Projects", FolderKanban], ["/analyzer", "AI Analyzer", ScanSearch]]],
  ["Production", [["/script", "Script Studio", PenLine], ["/voice", "Voice Studio", AudioLines], ["/walkthrough", "Website Walkthrough", Globe], ["/director", "Story Director", Wand2], ["/recordings", "Recordings", Video]]],
  ["Editing", [["/editor", "Video Editor", Clapperboard], ["/subtitles", "Subtitles", Captions], ["/assets", "Assets", Images]]],
  ["Library", [["/templates", "Templates", LayoutTemplate], ["/exports", "Exports", Download]]],
  ["Account", [["/settings", "Settings", Settings], ["/profile", "Profile", UserRound]]],
];
const FLAT = NAV.flatMap(([, items]) => items);
const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

/** Wraps a page that needs a selected project. */
export function NeedProject({ children }) {
  const { project, projectsLoading, openImport } = useApp();
  if (projectsLoading) return <div className="flex justify-center py-20"><Spinner /></div>;
  if (!project) return <Empty icon={<FolderOpen size={18} />} title="Select or create a project" hint="Every studio works on a project. Import a GitHub repository or a live site, or create one manually."><Btn variant="primary" onClick={openImport}>Create a project</Btn></Empty>;
  return children;
}

function Brand() {
  return (
    <div className="flex items-center gap-3 pb-5">
      <span className="brand-mark grid h-7 w-7 place-items-center rounded-[9px] text-[#14131b]"><Clapperboard size={15} strokeWidth={2.5} /></span>
      <span className="text-base font-bold tracking-[-.045em]">Demo<span className="font-normal text-[#88838e]">Forge</span></span>
    </div>
  );
}

const iconBtn = "grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[7px] border border-[#303238] bg-[#1a1b1f] text-[#a7a8b0] transition hover:bg-[#25262c] hover:text-white";

function ShellInner({ children }) {
  const path = usePathname(); const router = useRouter(); const toast = useToast();
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [authError, setAuthError] = useState("");
  const [projectId, setPid] = useState(() => { try { return typeof window === "undefined" ? null : localStorage.getItem("df_project"); } catch { return null; } });
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [q, setQ] = useState(""); const [qOpen, setQOpen] = useState(false);
  const [closed, setClosed] = useState(() => { try { return JSON.parse(localStorage.getItem("df_nav_closed") || "[]"); } catch { return []; } });
  const toggleGroup = (g) => setClosed((c) => { const n = c.includes(g) ? c.filter((x) => x !== g) : [...c, g]; try { localStorage.setItem("df_nav_closed", JSON.stringify(n)); } catch { /* storage unavailable */ } return n; });

  useEffect(() => {
    const k = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); document.getElementById("df-search")?.focus(); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => {
    let off = false;
    api("/auth/me").then((r) => { if (!off) setUser(r.user); })
      .catch((e) => { if (off) return; if (e.status === 401) router.replace("/login"); else setAuthError(e.message || "The server could not be reached."); })
      .finally(() => { if (!off) setChecking(false); });
    return () => { off = true; };
  }, [router]);

  const projects = useLoad(() => (user ? api("/projects") : Promise.resolve(null)), [user?.id]);
  const list = useMemo(() => projects.data?.projects || [], [projects.data]);
  // Falls back to the most recent project when nothing (or a deleted project) is selected.
  const project = list.find((p) => p.id === projectId) || list[0] || null;

  const setProjectId = useCallback((id) => {
    try { if (id) localStorage.setItem("df_project", id); else localStorage.removeItem("df_project"); } catch { /* storage unavailable */ }
    setPid(id || null);
  }, []);
  const reloadProjects = useCallback(() => projects.reload(true), [projects]);
  const openImport = useCallback(() => setImportOpen(true), []);
  const logout = async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); setUser(null); router.replace("/login"); };
  const matches = useMemo(() => (q.trim() ? list.filter((p) => `${p.name} ${p.description || ""}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 6) : []), [list, q]);
  const pick = (p) => { setProjectId(p.id); setQ(""); setQOpen(false); router.push("/analyzer"); };

  if (authError) return (
    <div className="login-bg grid min-h-screen place-items-center p-5">
      <div className="w-full max-w-sm rounded-2xl border border-[#393545] bg-panel/95 p-6 shadow-[0_30px_90px_#0008]">
        <Brand /><h1 className="mb-1.5 text-[19px] font-semibold">Can’t reach the server</h1>
        <p className="text-xs text-mute">{authError}</p><p className="mt-2 text-[11px] text-dim">Check that PostgreSQL is running and DATABASE_URL is correct, then reload.</p>
        <Btn className="mt-4 w-full" variant="primary" onClick={() => location.reload()}>Reload</Btn>
      </div>
    </div>
  );
  if (checking || !user) return (
    <div className="login-bg grid min-h-screen place-items-center p-5">
      <div className="w-full max-w-xs rounded-2xl border border-[#393545] bg-panel/95 p-6"><Brand /><p className="text-xs text-mute">Opening your project studio…</p>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-[#2a2b30]"><div className="h-full w-1/3 animate-pulse rounded-full bg-accent" /></div></div>
    </div>
  );

  const editor = path.startsWith("/editor");
  const current = FLAT.find(([href]) => (href === "/" ? path === "/" : path.startsWith(href)));
  const initials = (user.name || user.email || "DF").split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join("").toUpperCase();
  return (
    <Ctx.Provider value={{ user, projectId: project?.id || null, project, projects: list, projectsLoading: projects.loading && !projects.data, reloadProjects, setProjectId, openImport }}>
      <div className="flex h-screen overflow-hidden">
        <aside className={cx("fixed inset-y-0 left-0 z-30 flex shrink-0 flex-col border-r border-[#222328] bg-rail px-3 pb-3 pt-5 shadow-[15px_0_45px_#0006] transition-transform md:static md:translate-x-0 md:shadow-none", open ? "translate-x-0" : "-translate-x-full")} style={{ width: 248 }}>
          <Link href="/" className="px-2.5"><Brand /></Link>
          <Link href="/projects" onClick={() => setOpen(false)} className="mx-1 mb-5 flex items-center gap-2.5 rounded-[9px] border border-[#27292e] bg-panel px-3 py-2.5 transition hover:bg-[#1d1e22]">
            <span className="h-2 w-2 rounded-full bg-[#8dd8a1] shadow-[0_0_0_3px_#8dd8a116]" />
            <span className="min-w-0 flex-1"><b className="block truncate text-[11px] font-semibold">{project ? project.name : "Studio workspace"}</b><small className="text-[10px] text-mute">{list.length} project{list.length === 1 ? "" : "s"} · {project ? "active" : "none selected"}</small></span>
            <ChevronRight size={14} className="text-[#737681]" />
          </Link>
          <nav className="flex-1 overflow-y-auto px-1" aria-label="Main">
            {NAV.map(([group, items]) => {
              const isClosed = closed.includes(group) && !items.some(([h]) => (h === "/" ? path === "/" : path.startsWith(h)));
              return (
              <div key={group} className="mb-4">
                <button type="button" onClick={() => toggleGroup(group)} aria-expanded={!isClosed} className="flex w-full items-center justify-between rounded px-2.5 pb-1.5 pt-1 text-[9px] font-bold uppercase tracking-[.13em] text-[#656873] transition hover:text-[#a2a3ac]">{group}<ChevronDown size={11} className={cx("transition-transform", isClosed && "-rotate-90")} /></button>
                {!isClosed && items.map(([href, label, Icon]) => {
                  const active = href === "/" ? path === "/" : path.startsWith(href);
                  return <Link key={href} href={href} title={label} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined} className={cx("relative my-px flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] leading-snug transition", active ? "nav-active bg-[#24212f] text-[#eeeaff]" : "text-[#a2a3ac] hover:bg-[#1a1b1f] hover:text-[#e9e8ed]")}><Icon size={16} strokeWidth={1.8} className={active ? "text-[#b2a5ff]" : "text-[#787a83]"} />{label}{href === "/projects" && list.length > 0 && <span className="ml-auto rounded-md bg-[#27292e] px-1.5 py-px text-[11px] text-[#b1b2ba]">{list.length}</span>}</Link>;
                })}
              </div>
              );
            })}
          </nav>
          <div className="border-t border-[#24252a] px-1.5 pt-3">
            <div className="flex items-center gap-2.5 px-1.5">
              <span className="grid h-7 w-7 place-items-center rounded-[9px] bg-[#302c46] text-[11px] font-semibold text-[#c8bcff]">{initials}</span>
              <span className="min-w-0 flex-1"><b className="block truncate text-[11px] font-semibold">{user.name || "Account"}</b><small className="block truncate text-[10px] text-[#747781]">{user.email}</small></span>
              <button onClick={logout} aria-label="Sign out" title="Sign out" className={iconBtn}><LogOut size={14} /></button>
            </div>
          </div>
        </aside>
        {open && <div className="fixed inset-0 z-20 bg-black/50 md:hidden" onClick={() => setOpen(false)} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="z-10 flex h-[62px] shrink-0 items-center gap-3 border-b border-[#242529] bg-bg/90 px-4 backdrop-blur-xl md:px-8">
            <button className={cx(iconBtn, "md:hidden")} aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={15} /></button>
            <div className="hidden items-center gap-2 text-[11px] text-[#777984] sm:flex"><span>DemoForge</span><ChevronRight size={12} className="text-[#5b5d65]" /><span className="text-[#e1e0e6]">{current ? current[1] : "Studio"}</span></div>
            <div className="ml-auto flex items-center gap-3">
              <div className="relative hidden lg:block">
                <div className="flex h-[31px] w-56 items-center gap-2 rounded-[7px] border border-[#2b2d32] px-2.5 text-[#777a84]">
                  <Search size={13} />
                  <input id="df-search" aria-label="Search projects" value={q} onChange={(e) => { setQ(e.target.value); setQOpen(true); }} onFocus={() => setQOpen(true)} onBlur={() => setTimeout(() => setQOpen(false), 150)}
                    onKeyDown={(e) => { if (e.key === "Enter" && matches[0]) pick(matches[0]); if (e.key === "Escape") setQOpen(false); }}
                    placeholder="Search projects..." className="w-full min-w-0 bg-transparent text-[11px] text-[#eee] outline-none placeholder:text-[#696b74]" />
                  <span className="shrink-0 whitespace-nowrap rounded border border-[#373940] px-1 text-[9px] leading-[14px] text-[#787a82]">Ctrl K</span>
                </div>
                {qOpen && q.trim() && <div className="absolute left-0 right-0 top-10 z-50 rounded-lg border border-[#383a41] bg-[#1b1c20] p-1.5 shadow-[0_14px_30px_#0009]">
                  {matches.length ? matches.map((p) => <button key={p.id} onMouseDown={() => pick(p)} className="flex w-full items-center justify-between gap-2 rounded-[5px] px-2 py-2 text-left text-[11px] text-[#d8d8df] hover:bg-[#28292f]"><span className="truncate">{p.name}</span><small className="text-[9px] text-[#878993]">{p.sourceType}</small></button>) : <div className="p-2 text-[11px] text-dim">No projects match.</div>}
                </div>}
              </div>
              <div className="hidden h-[18px] w-px bg-[#292a30] lg:block" />
              <label className="flex items-center gap-2 rounded-lg border border-[#2b2d33] bg-[#18191d] px-2.5 py-1 text-[10px] text-[#92949d]">
                <span className="hidden whitespace-nowrap sm:inline">Project</span>
                <span className="relative flex items-center text-[#aaa0e2]">
                  <select aria-label="Current project" value={project?.id || ""} onChange={(e) => setProjectId(e.target.value)} className="max-w-44 cursor-pointer appearance-none bg-transparent py-0.5 pr-5 text-[11px] text-[#e9e8ed] outline-none">
                    {!list.length && <option value="">No projects yet</option>}{list.map((p) => <option key={p.id} value={p.id} className="bg-[#18191d]">{p.name}</option>)}
                  </select>
                  <ChevronDown size={12} className="pointer-events-none absolute right-0 text-[#777a82]" />
                </span>
              </label>
              <Btn variant="primary" size="sm" onClick={openImport}><Plus size={13} />New project</Btn>
            </div>
          </header>
          {projects.error && <div className="flex items-center gap-2.5 border-b border-[#4b2a31] bg-[#28191d] px-4 py-2 text-xs text-[#ffadb4] md:px-8" role="alert"><Activity size={14} /><span className="flex-1">{projects.error}</span><Btn size="sm" variant="ghost" onClick={() => projects.reload()}>Retry</Btn></div>}
          <main className={cx("min-h-0 flex-1", editor ? "overflow-hidden" : "overflow-y-auto p-4 md:px-8 md:pb-14 md:pt-8")}>{children}</main>
        </div>
      </div>
      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} onCreated={(p, warn) => { setImportOpen(false); setProjectId(p.id); reloadProjects(); toast(warn || `Project imported · ${p.name}`, warn ? "bad" : "ok"); router.push("/analyzer"); }} />}
    </Ctx.Provider>
  );
}

export function Shell({ children }) {
  const path = usePathname();
  if (path === "/login") return <ToastProvider>{children}</ToastProvider>;
  return <ToastProvider><ShellInner>{children}</ShellInner></ToastProvider>;
}
