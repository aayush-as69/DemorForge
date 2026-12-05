"use client";
import { useCallback, useEffect, useState } from "react";

/** Playhead + play/pause clock (requestAnimationFrame) and the editor's keyboard shortcuts. */
export function useEditorPlayback({ total, undo, redo }) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now(); let raf;
    const step = (now) => {
      const dt = (now - last) / 1000; last = now;
      setT((x) => { const n = x + dt; if (n >= total) { setPlaying(false); return total; } return n; });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, total]);

  useEffect(() => {
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
      if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (mod && k === "y") { e.preventDefault(); redo(); }
      else if (e.code === "Space") { e.preventDefault(); setPlaying((p) => !p); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const seek = useCallback((x) => { setPlaying(false); setT(x); }, []);
  const reset = useCallback(() => { setT(0); setPlaying(false); }, []);
  return { t, setT, playing, setPlaying, seek, reset };
}
