"use client";
import { useCallback, useRef, useState } from "react";
import { clone, newHistory, pushSnapshot, recordChange, redoStep, undoStep } from "@/lib/timeline";

/** Editable timeline state with undo/redo and dirty tracking. The pure logic lives in lib/timeline.js. */
export function useEditorHistory() {
  const [tl, setTl] = useState(null);
  const ref = useRef(null);
  const hist = useRef(newHistory());
  const [dirty, setDirty] = useState(false);
  const [depth, setDepth] = useState({ past: 0, future: 0 });
  const sync = useCallback(() => setDepth({ past: hist.current.past.length, future: hist.current.future.length }), []);
  const set = useCallback((next) => { ref.current = next; setTl(next); }, []);

  /** Replaces the timeline (new draft / version loaded) and clears history. */
  const load = useCallback((timeline) => { hist.current = newHistory(); set(clone(timeline)); setDirty(false); sync(); }, [set, sync]);
  /** Applies a mutation to a copy of the timeline as ONE undoable step; same `key` within ~1s coalesces. */
  const apply = useCallback((fn, key = "") => {
    const cur = ref.current; if (!cur) return;
    const next = clone(cur); fn(next);
    recordChange(hist.current, cur, key); set(next); setDirty(true); sync();
  }, [set, sync]);
  /** Live (non-undoable) update, for drags; finish with commit(snapshot). */
  const live = useCallback((fn) => { if (!ref.current) return; const next = clone(ref.current); fn(next); set(next); }, [set]);
  const snapshot = useCallback(() => clone(ref.current), []);
  const commit = useCallback((snap) => { pushSnapshot(hist.current, snap); setDirty(true); sync(); }, [sync]);
  const undo = useCallback(() => { const prev = undoStep(hist.current, ref.current); if (prev) { set(prev); setDirty(true); sync(); } }, [set, sync]);
  const redo = useCallback(() => { const nxt = redoStep(hist.current, ref.current); if (nxt) { set(nxt); setDirty(true); sync(); } }, [set, sync]);

  return { tl, load, apply, live, snapshot, commit, undo, redo, dirty, setDirty, canUndo: depth.past > 0, canRedo: depth.future > 0 };
}
