"use client";
import { useEffect, useRef, useState } from "react";
import { GitBranch, Globe, MoreHorizontal, Pencil, PenLine, Trash2 } from "lucide-react";
import { Btn, Field, Input, Modal, Textarea, ErrorBox, cx } from "./ui";
import { api } from "./api";

const HUES = [262, 280, 245, 300, 226, 320];
const hue = (s) => HUES[[...String(s)].reduce((n, c) => n + c.charCodeAt(0), 0) % HUES.length];
const SOURCE_ICON = { github: GitBranch, website: Globe, manual: PenLine };

/** Generated cover (not a screenshot): colour comes from the project id, initials from its name. */
export function ProjectThumb({ project, className }) {
  const h = hue(project.id); const Icon = SOURCE_ICON[project.sourceType] || PenLine;
  const initials = project.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <div aria-hidden="true" className={cx("relative grid shrink-0 place-items-center overflow-hidden rounded-lg", className)} style={{ background: `linear-gradient(135deg, hsl(${h} 45% 24%), hsl(${h + 30} 40% 13%))` }}>
      <span className="text-lg font-bold tracking-tight text-white/85">{initials}</span>
      <Icon size={12} className="absolute bottom-1.5 right-1.5 text-white/55" />
    </div>
  );
}

/** Derived from real counts: no invented states. */
export function projectStatus(p) {
  const c = p.counts || {};
  if (c.exports > 0) return { label: "Exported", tone: "ok" };
  if (c.drafts > 0) return { label: "Editing", tone: "accent" };
  if (c.scripts > 0) return { label: "Scripting", tone: "accent" };
  if (p.analysisMeta?.approvedAt) return { label: "Analyzed", tone: "default" };
  return { label: "New", tone: "default" };
}

/** Three-dot menu: closes on outside click and Escape. */
export function ProjectMenu({ project, onOpen, onEdit, onDelete }) {
  const [open, setOpen] = useState(false); const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const item = "flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs hover:bg-[#2a2c33]";
  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Actions for ${project.name}`} onClick={() => setOpen((v) => !v)} className="grid h-7 w-7 place-items-center rounded-md border border-transparent text-mute transition hover:border-line2 hover:bg-panel2 hover:text-white"><MoreHorizontal size={15} /></button>
      {open && (
        <div role="menu" className="absolute right-0 top-8 z-30 w-36 rounded-lg border border-[#383a41] bg-[#1b1c20] p-1 shadow-[0_14px_30px_#0009]">
          <button role="menuitem" className={item} onClick={() => { setOpen(false); onOpen(); }}>Open</button>
          <button role="menuitem" className={item} onClick={() => { setOpen(false); onEdit(); }}><Pencil size={12} /> Edit details</button>
          <button role="menuitem" className={cx(item, "text-bad")} onClick={() => { setOpen(false); onDelete(); }}><Trash2 size={12} /> Delete</button>
        </div>
      )}
    </div>
  );
}

/** Reusable confirmation for destructive actions. `onConfirm` may be async; errors are shown inside the dialog. */
export function ConfirmDialog({ title, description, confirmLabel = "Delete", onConfirm, onClose }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const go = async () => { setBusy(true); setErr(""); try { await onConfirm(); onClose(); } catch (e) { setErr(e.message); setBusy(false); } };
  return (
    <Modal title={title} description={description} onClose={onClose} className="!max-w-[440px]">
      <ErrorBox error={err} />
      <div className="mt-3 flex justify-end gap-2"><Btn onClick={onClose}>Cancel</Btn><Btn variant="danger" loading={busy} onClick={go}>{confirmLabel}</Btn></div>
    </Modal>
  );
}

/** Edit name + description (PUT /projects/:id). */
export function EditProjectDialog({ project, onSaved, onClose }) {
  const [name, setName] = useState(project.name); const [description, setDescription] = useState(project.description || "");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const save = async (e) => {
    e.preventDefault(); if (!name.trim()) return setErr("Give the project a name.");
    setBusy(true); setErr("");
    try { const r = await api(`/projects/${project.id}`, { method: "PUT", body: { name: name.trim(), description } }); onSaved(r.project); onClose(); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <Modal title="Edit project" onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <Field label="Name"><Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Field label="Description"><Textarea rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <div className="flex justify-end gap-2"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn type="submit" variant="primary" loading={busy}>Save changes</Btn></div>
      </form>
    </Modal>
  );
}

/** Promise-based confirmation: `if (!(await ask({ title, description, confirmLabel }))) return;` — render `dialog` once. */
export function useConfirm() {
  const [req, setReq] = useState(null);
  const ask = (opts) => new Promise((resolve) => setReq({ ...opts, resolve }));
  const finish = (v) => { req?.resolve(v); setReq(null); };
  const dialog = req ? <ConfirmDialog title={req.title} description={req.description} confirmLabel={req.confirmLabel || "Continue"} onConfirm={() => finish(true)} onClose={() => finish(false)} /> : null;
  return [ask, dialog];
}
