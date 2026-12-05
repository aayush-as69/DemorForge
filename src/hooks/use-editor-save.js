"use client";
import { useState } from "react";
import { api } from "@/components/api";

/** Save / approve / create-draft actions with shared saving + error state. */
export function useEditorSave({ did, tl, dirty, onSaved, onApproved, toast }) {
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setSaving(true); setErr("");
    try { const r = await api(`/drafts/${did}`, { method: "PUT", body: { timeline: tl } }); onSaved(r.draft); toast("Draft saved"); }
    catch (e) { setErr(e.message); } finally { setSaving(false); }
  };
  const approve = async () => {
    try { if (dirty) await save(); const r = await api(`/drafts/${did}/approve`, { method: "POST" }); onApproved(r.draft); toast("Draft approved for export"); }
    catch (e) { setErr(e.message); }
  };
  return { saving, err, setErr, save, approve };
}
