"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, useLoad } from "@/components/api";
import { useApp, NeedProject } from "@/components/shell";
import { Btn, Card, CardHead, Badge, Field, Input, Notice, ErrorBox, PageHead, Empty, statusTone, useToast } from "@/components/ui";

const host = (u) => { try { return new URL(u).hostname; } catch { return u; } };

function Inner() {
  const { project } = useApp(); const toast = useToast();
  const pw = useLoad(() => api("/playwright/status"), []);
  const list = useLoad(() => api(`/projects/${project.id}/walkthroughs`), [project.id], { poll: (d) => (d?.walkthroughs?.some((w) => w.status === "running") ? 2500 : 0) || 0 });
  const [selId, setWid] = useState(null); const [url, setUrl] = useState(project.siteUrl || ""); const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  const [cred, setCred] = useState({ use: false, consent: false, loginUrl: "", username: "", password: "" });
  const [job, setJob] = useState(null);
  const wts = list.data?.walkthroughs || [];
  const wid = wts.some((w) => w.id === selId) ? selId : wts[0]?.id || null;
  const det = useLoad(() => (wid ? api(`/walkthroughs/${wid}`) : Promise.resolve(null)), [wid, wts.find((w) => w.id === wid)?.status], { poll: (d) => (d?.walkthrough?.status === "running" ? 2500 : 0) });
  const wt = det.data?.walkthrough; const assets = Object.fromEntries((det.data?.assets || []).map((a) => [a.id, a]));
  const [planEdit, setPlanEdit] = useState(null); // { id, plan } unsaved local edits
  const plan = planEdit && planEdit.id === wt?.id ? planEdit.plan : wt?.plan || null;
  const setPlan = (p) => setPlanEdit({ id: wt.id, plan: p });
  useEffect(() => { if (!wt || wt.status !== "running") return; const t = setInterval(async () => { const j = (await api("/jobs?type=walkthrough").catch(() => null))?.jobs?.find((x) => x.params?.walkthroughId === wt.id); if (j) setJob(j); }, 2000); return () => clearInterval(t); }, [wt?.id, wt?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (name, fn) => { setBusy(name); setErr(""); try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(""); } };
  const inspect = () => act("inspect", async () => { const r = await api(`/projects/${project.id}/walkthroughs`, { method: "POST", body: { url, extraHosts: extra.split(",").map((s) => s.trim()).filter(Boolean) } }); setWid(r.walkthrough.id); list.reload(true); toast("Site inspected — review the proposed plan"); });
  const savePlan = () => act("plan", async () => { const r = await api(`/walkthroughs/${wt.id}/plan`, { method: "PUT", body: { plan } }); toast(r.dropped?.length ? `Saved (${r.dropped.length} invalid step(s) removed)` : "Plan saved"); det.reload(true); });
  const approve = () => act("approve", async () => { await api(`/walkthroughs/${wt.id}/plan`, { method: "PUT", body: { plan } }); await api(`/walkthroughs/${wt.id}/approve`, { method: "POST", body: { useCredentials: cred.use, consentToCredentials: cred.consent, loginUrl: cred.loginUrl || undefined, username: cred.username, password: cred.password } }); setCred({ ...cred, password: "" }); toast("Plan approved"); det.reload(true); list.reload(true); });
  const run = () => act("run", async () => { const r = await api(`/walkthroughs/${wt.id}/run`, { method: "POST" }); setJob(r.job); toast("Browser agent started"); det.reload(true); list.reload(true); });
  const cancel = () => act("cancel", async () => { await api(`/jobs/${job.id}/cancel`, { method: "POST" }); toast("Cancelling…", "warn"); });
  const rmStep = (wi, si) => setPlan({ ...plan, workflows: plan.workflows.map((w, i) => (i === wi ? { ...w, steps: w.steps.filter((_, j) => j !== si) } : w)).filter((w) => w.steps.length) });
  const insp = wt?.inspection; const res = wt?.results;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHead title="Website Walkthrough" sub="An AI browser agent inspects your deployed site, proposes a demo plan, and — only after you approve — records it with Playwright." />
      {pw.data && !pw.data.playwright.available && <div className="mb-4"><Notice>Browser automation is not available on this server: {pw.data.playwright.hint} Use the <Link className="underline" href="/recordings">manual Recordings studio</Link> instead.</Notice></div>}
      <Card className="mb-4"><CardHead title="1 · Target site" sub="Public URLs only. Navigation is restricted to the approved domains; private and internal addresses are blocked." />
        <div className="grid gap-3 p-4 md:grid-cols-[2fr_1fr_auto]"><Field label="Deployed site URL"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://app.example.com" /></Field><Field label="Extra approved hosts (optional)"><Input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="auth.example.com" /></Field>
          <div className="flex items-end"><Btn variant="primary" onClick={inspect} loading={busy === "inspect"} disabled={!url}>{busy === "inspect" ? "Inspecting…" : "Inspect & plan"}</Btn></div></div></Card>
      <ErrorBox error={err} />
      {wts.length > 1 && <div className="my-3 flex flex-wrap gap-2">{wts.map((w) => <button key={w.id} onClick={() => setWid(w.id)} className={`rounded-md border px-2.5 py-1 text-xs ${w.id === wid ? "border-accent bg-panel2" : "border-line text-mute"}`}>{host(w.url)} · <span className="text-ink">{w.status}</span></button>)}</div>}
      {!wt ? (list.loading ? null : <Empty title="No walkthroughs yet" hint="Enter your site URL above to let the agent inspect it." />) : (
        <div className="mt-4 space-y-4">
          <div className="flex items-center gap-2"><Badge tone={statusTone(wt.status)}>{wt.status}</Badge><span className="text-sm text-mute">{wt.url}</span><span className="text-xs text-mute">approved hosts: {wt.allowedHosts.join(", ")}</span></div>
          {wt.error && <ErrorBox error={wt.error} />}
          {insp && <Card><CardHead title="2 · What the agent found" sub={`${insp.pages.length} pages inspected`} />
            <div className="grid gap-3 p-4 sm:grid-cols-2 md:grid-cols-3">{insp.pages.map((p) => <div key={p.url} className="overflow-hidden rounded-md border border-line">{assets[p.assetId] && <img src={assets[p.assetId].url} alt={p.title} className="aspect-video w-full object-cover" />}<div className="p-2 text-xs"><div className="truncate font-medium">{p.title || p.url}</div><div className="truncate text-mute">{p.url}</div><div className="mt-1 flex gap-1">{p.hasLogin && <Badge tone="warn">login form</Badge>}{p.captcha && <Badge tone="bad">CAPTCHA</Badge>}<Badge>{p.elements.length} elements</Badge></div></div></div>)}</div>
            {(insp.broken.length > 0) && <div className="border-t border-line p-4"><div className="mb-1 text-xs font-medium text-warn">Broken or inaccessible pages ({insp.broken.length})</div>{insp.broken.map((b, i) => <div key={i} className="text-xs text-mute">{b.url} — {b.status ? `HTTP ${b.status}` : b.error}</div>)}</div>}
            {insp.captcha && <div className="px-4 pb-4"><Notice>A CAPTCHA was detected. DemoForge never bypasses CAPTCHAs — record those parts manually.</Notice></div>}</Card>}
          {plan && <Card><CardHead title="3 · Proposed demonstration plan" sub={plan.summary}><Badge>{plan.generator}</Badge><Btn size="sm" onClick={savePlan} loading={busy === "plan"} disabled={wt.status === "running"}>Save plan</Btn></CardHead>
            {plan.warning && <div className="px-4 pt-3"><Notice>{plan.warning}</Notice></div>}
            <div className="divide-y divide-line">{plan.workflows.map((w, wi) => <div key={w.id} className="p-4"><div className="flex items-center justify-between"><div className="font-medium">{w.title} <span className="text-xs font-normal text-mute">→ scene: {w.sceneHint}</span></div><Btn size="sm" variant="ghost" onClick={() => setPlan({ ...plan, workflows: plan.workflows.filter((_, i) => i !== wi) })}>Remove workflow</Btn></div>
              <ol className="mt-2 space-y-1">{w.steps.map((s, si) => <li key={si} className="flex items-center gap-2 text-xs"><Badge>{s.type}</Badge><span className="flex-1 text-mute">{s.label}</span><button className="text-mute hover:text-bad" aria-label="Remove step" onClick={() => rmStep(wi, si)}>✕</button></li>)}</ol></div>)}</div>
            <div className="border-t border-line p-4 text-xs text-mute">Safety: the agent never purchases, pays, deletes, logs out, submits forms (other than an approved login) or bypasses CAPTCHAs. Steps can only reference pages and elements discovered above.</div></Card>}
          {plan && ["planned", "approved", "failed", "cancelled", "partial", "completed"].includes(wt.status) && <Card><CardHead title="4 · Approve & run" />
            <div className="space-y-3 p-4">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cred.use} onChange={(e) => setCred({ ...cred, use: e.target.checked })} /> Use a test account to show pages behind login</label>
              {cred.use && <div className="grid gap-3 rounded-md border border-line p-3 md:grid-cols-3"><Field label="Login page URL (approved domain)"><Input value={cred.loginUrl} onChange={(e) => setCred({ ...cred, loginUrl: e.target.value })} placeholder={wt.url} /></Field><Field label="Username / email"><Input value={cred.username} onChange={(e) => setCred({ ...cred, username: e.target.value })} autoComplete="off" /></Field><Field label="Password"><Input type="password" value={cred.password} onChange={(e) => setCred({ ...cred, password: e.target.value })} autoComplete="new-password" /></Field>
                <label className="flex items-start gap-2 text-xs text-warn md:col-span-3"><input type="checkbox" className="mt-0.5" checked={cred.consent} onChange={(e) => setCred({ ...cred, consent: e.target.checked })} /> I approve DemoForge&apos;s browser agent to sign in with this test account. Credentials are encrypted, used only for this run, and deleted afterwards. Use a dedicated, low-privilege account.</label></div>}
              <div className="flex flex-wrap items-center gap-2"><Btn onClick={approve} loading={busy === "approve"} disabled={wt.status === "running" || (cred.use && !cred.consent)}>{wt.status === "approved" ? "Re-approve plan" : "Approve plan"}</Btn>
                <Btn variant="primary" onClick={run} loading={busy === "run"} disabled={wt.status !== "approved"}>▶ Run browser agent</Btn>{wt.status === "running" && job && <Btn variant="danger" onClick={cancel}>Cancel</Btn>}</div>
              {wt.status === "running" && <div><div className="mb-1 flex justify-between text-xs text-mute"><span>Recording workflows…</span><span>{job?.progress ?? 0}%</span></div><div className="h-2 overflow-hidden rounded bg-panel2"><div className="h-full bg-accent transition-all" style={{ width: `${job?.progress ?? 3}%` }} /></div><pre className="mt-2 max-h-40 overflow-auto rounded bg-bg p-2 text-[11px] text-mute">{job?.log || "Starting browser…"}</pre></div>}
            </div></Card>}
          {res && <Card><CardHead title="5 · Captured footage" sub="Real recordings and screenshots, labelled by outcome" />
            {res.loginError && <div className="p-4"><ErrorBox error={res.loginError} /></div>}
            <div className="divide-y divide-line">{res.workflows.map((w) => <div key={w.workflowId} className="p-4"><div className="mb-2 flex items-center gap-2"><Badge tone={statusTone(w.status)}>{w.status === "success" ? "recorded" : w.status}</Badge><span className="font-medium">{w.title}</span></div>
              <div className="grid gap-3 md:grid-cols-2">{w.videoAssetId && assets[w.videoAssetId] && <video controls preload="metadata" src={assets[w.videoAssetId].url} className="w-full rounded-md border border-line bg-black" />}
                <ol className="space-y-1 text-xs">{w.steps.map((s) => <li key={s.index} className="flex gap-2"><span className={s.status === "success" ? "text-ok" : "text-bad"}>{s.status === "success" ? "✓" : "✗"}</span><span className="text-mute">{s.label}{s.error && <span className="text-bad"> — {s.error}</span>}</span></li>)}</ol></div>
              {w.status !== "success" && <p className="mt-2 text-xs text-warn">Some steps failed. Footage from failed workflows is not treated as a successful recording — you can record this part manually in <Link className="underline" href="/recordings">Recordings</Link>.</p>}
              <div className="mt-2 flex flex-wrap gap-2">{(w.screenshotAssetIds || []).map((id) => assets[id] && <img key={id} src={assets[id].url} alt={assets[id].name} className="h-16 rounded border border-line" />)}</div></div>)}</div>
            {res.sceneLinks?.length > 0 && <div className="border-t border-line p-4 text-xs text-mute">Associated with script scenes: {res.sceneLinks.map((l) => l.sceneTitle).join(" · ")}. Adjust in <Link className="underline" href="/assets">Assets</Link>.</div>}
            <div className="border-t border-line p-4"><Link href="/editor"><Btn variant="ok">Send footage to the Video Editor →</Btn></Link></div></Card>}
        </div>)}
    </div>
  );
}
export default function Page() { return <NeedProject><Keyed /></NeedProject>; }
function Keyed() { const { project } = useApp(); return <Inner key={project.id} />; }
