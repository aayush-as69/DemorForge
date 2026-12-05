"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export async function api(path, { method = "GET", body, form } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: form || (body ? JSON.stringify(body) : undefined),
    credentials: "same-origin",
  });
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("json") ? await res.json().catch(() => ({})) : null;
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !location.pathname.startsWith("/login")) location.href = "/login";
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status; err.code = data?.code; err.details = data?.details;
    throw err;
  }
  return data ?? res;
}

/** Load data on mount / when deps change. `poll` (ms) re-fetches silently. */
export function useLoad(fn, deps = [], { poll } = {}) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const fnRef = useRef(fn); fnRef.current = fn;
  const reload = useCallback(async (silent) => {
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try { const data = await fnRef.current(); setState({ data, loading: false, error: null }); return data; }
    catch (e) { setState((s) => ({ data: silent ? s.data : null, loading: false, error: e.message })); }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, deps);
  useEffect(() => { const ms = typeof poll === "function" ? poll(state.data) : poll; if (!ms) return; const t = setInterval(() => reload(true), ms); return () => clearInterval(t); }, [poll, reload, state.data]);
  return { ...state, reload, setData: (d) => setState((s) => ({ ...s, data: typeof d === "function" ? d(s.data) : d })) };
}

export const fmtTime = (s) => { s = Math.max(0, Number(s) || 0); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`; };
export const fmtBytes = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
export const ago = (d) => { const s = (Date.now() - new Date(d).getTime()) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
