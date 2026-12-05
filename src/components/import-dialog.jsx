"use client";
import { useState } from "react";
import { Sparkles } from "lucide-react";
import { api } from "./api";
import { Btn, ErrorBox, Field, Input, Modal, Textarea, cx } from "./ui";

const SOURCES = [
  { id: "github", title: "GitHub repository", description: "Inspect source, paths & README" },
  { id: "website", title: "Live application", description: "Analyze public page evidence" },
  { id: "manual", title: "Manual project", description: "Add context & upload media" },
];
const ACCEPT = "image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/wav,audio/mpeg";

/** Create-project dialog. Talks to the three import endpoints; optional first asset upload. */
export function ImportDialog({ onClose, onCreated }) {
  const [type, setType] = useState("github");
  const [f, setF] = useState({ url: "", name: "", description: "", repoUrl: "" });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    let project = null;
    try {
      const r = type === "github" ? await api("/projects/import/github", { method: "POST", body: { url: f.url.trim(), name: f.name.trim() || undefined } })
        : type === "website" ? await api("/projects/import/website", { method: "POST", body: { url: f.url.trim(), name: f.name.trim() || undefined } })
        : await api("/projects", { method: "POST", body: { name: f.name.trim(), description: f.description, repoUrl: f.repoUrl.trim() || undefined, siteUrl: f.url.trim() || undefined } });
      project = r.project;
      if (file) {
        const kind = file.type.startsWith("video") ? "recording" : file.type.startsWith("audio") ? "audio" : "screenshot";
        const form = new FormData(); form.set("file", file); form.set("kind", kind); form.set("name", file.name);
        try { await api(`/projects/${project.id}/assets`, { method: "POST", form }); }
        catch (x) { onCreated(project, `Project created, but the media upload failed: ${x.message}`); return; }
      }
      onCreated(project);
    } catch (x) { setError(x.message || "Import failed. Check the URL and try again."); }
    finally { setBusy(false); }
  };

  return (
    <Modal title="Create a project" description="Import implementation evidence or start with a manual project." onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Project source">
          {SOURCES.map((o) => (
            <button key={o.id} type="button" role="radio" aria-checked={type === o.id} onClick={() => { setType(o.id); setError(""); }}
              className={cx("rounded-lg border p-2.5 text-left transition", type === o.id ? "border-[#8273c5] bg-[#211e2a]" : "border-[#2f3137] bg-[#131416] hover:border-line2")}>
              <b className="mb-0.5 block text-xs">{o.title}</b><span className="block text-[11px] leading-snug text-[#8f9099]">{o.description}</span>
            </button>
          ))}
        </div>
        {type !== "manual" ? (
          <>
            <Field label={type === "github" ? "Public repository URL" : "Public deployed application URL"} hint={type === "github" ? "GitHub is read server-side. Repository code is never executed." : "Only public HTTP(S) pages; local and private network destinations are blocked."}>
              <Input type="url" required autoFocus value={f.url} onChange={set("url")} placeholder={type === "github" ? "https://github.com/owner/repository" : "https://your-product.com"} />
            </Field>
            <Field label="Project name override · optional"><Input value={f.name} onChange={set("name")} maxLength={120} placeholder="Use the name found in the source" /></Field>
          </>
        ) : (
          <>
            <Field label="Project name"><Input required autoFocus value={f.name} onChange={set("name")} maxLength={120} placeholder="e.g. Atlas project tracker" /></Field>
            <Field label="What does your project do?" hint="This is the only source of truth for manual projects — describe only what you built."><Textarea rows={4} value={f.description} onChange={set("description")} maxLength={2000} placeholder="Describe only the functionality you've built…" /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Repository URL · optional"><Input type="url" value={f.repoUrl} onChange={set("repoUrl")} placeholder="https://github.com/…" /></Field>
              <Field label="Live URL · optional"><Input type="url" value={f.url} onChange={set("url")} placeholder="https://…" /></Field>
            </div>
          </>
        )}
        <Field label="Initial asset · optional" hint="PNG/JPEG/WebP, MP4/WebM, WAV/MP3. More can be added later in Assets and Recordings.">
          <Input type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] || null)} className="cursor-pointer text-xs text-mute file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-panel3 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-ink" />
        </Field>
        <ErrorBox error={error} />
        <div className="mt-4 flex items-center justify-end gap-2 border-t border-line pt-4">
          <Btn type="button" size="sm" onClick={onClose}>Cancel</Btn>
          <Btn type="submit" variant="primary" loading={busy}><Sparkles size={14} /> {busy ? (type === "manual" ? "Creating…" : "Inspecting source…") : type === "manual" ? "Create project" : "Import & inspect"}</Btn>
        </div>
      </form>
    </Modal>
  );
}
