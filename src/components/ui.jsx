"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { FolderOpen, CheckCircle2, AlertTriangle, XCircle, X } from "lucide-react";

const cx = (...a) => a.filter(Boolean).join(" ");
export { cx };

export function Btn({ variant = "default", size = "md", className, loading, children, ...p }) {
  const v = {
    primary: "bg-accent hover:bg-accent2 text-accent-ink border-transparent",
    default: "bg-panel2 hover:bg-panel3 text-ink border-line2 hover:border-[#40424a]",
    ghost: "bg-transparent hover:bg-panel2 text-mute hover:text-ink border-transparent",
    danger: "bg-[#351c20] hover:bg-[#452328] text-[#ffb0b5] border-[#4b272d]",
    ok: "bg-[#1a2a20] hover:bg-[#203227] text-ok border-[#2d4636]",
  }[variant];
  const s = { sm: "min-h-7 px-2.5 text-xs rounded-[7px]", md: "min-h-[34px] px-3.5 text-[13px] rounded-lg", lg: "min-h-10 px-5 text-sm rounded-lg" }[size];
  return (
    <button {...p} disabled={p.disabled || loading} className={cx("inline-flex items-center justify-center gap-2 border font-semibold whitespace-nowrap transition active:translate-y-px disabled:opacity-50 disabled:cursor-not-allowed", v, s, className)}>
      {loading && <Spinner />}{children}
    </button>
  );
}
export const Spinner = ({ className }) => <span role="status" aria-label="Loading" className={cx("inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent", className)} />;
export const Card = ({ className, children, ...p }) => <div {...p} className={cx("rounded-xl border border-line bg-panel", className)}>{children}</div>;
export const CardHead = ({ title, sub, children }) => (
  <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5">
    <div><h3 className="text-[13px] font-semibold">{title}</h3>{sub && <p className="mt-0.5 text-xs text-mute">{sub}</p>}</div>
    <div className="flex items-center gap-2">{children}</div>
  </div>
);
export function Badge({ tone = "default", children, className }) {
  const t = {
    default: "bg-panel2 text-[#b4b5bd] border-line2",
    ok: "bg-[#1a2a20] text-[#a6dfb2] border-[#2d4636]",
    warn: "bg-[#30271a] text-[#ebca8a] border-[#4a3b25]",
    bad: "bg-[#321d21] text-[#ffabb2] border-[#4d2b31]",
    accent: "bg-violet-soft text-[#c7baff] border-violet-line",
  }[tone];
  return <span className={cx("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium", t, className)}>{children}</span>;
}
export const statusTone = (s) => ({ completed: "ok", success: "ok", approved: "ok", running: "accent", queued: "default", planned: "accent", partial: "warn", failed: "bad", cancelled: "warn", draft: "default" }[s] || "default");
export const IconTile = ({ children, className }) => <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#38314e] bg-[#252237] text-[#b5a8ff]", className)}>{children}</span>;
export const Empty = ({ title, hint, children, icon }) => (
  <div className="flex min-h-48 flex-col items-center justify-center rounded-xl border border-dashed border-line px-6 py-10 text-center">
    <IconTile className="mb-3">{icon && typeof icon !== "string" ? icon : <FolderOpen size={18} />}</IconTile>
    <div className="text-[13px] font-semibold">{title}</div>
    {hint && <p className="mt-1.5 max-w-md text-xs leading-relaxed text-mute">{hint}</p>}<div className="mt-4">{children}</div>
  </div>
);
export const ErrorBox = ({ error, children }) => error ? <div role="alert" className="rounded-lg border border-[#4b2a31] bg-[#28191d] px-3 py-2 text-sm text-[#ffadb4]">{error}{children}</div> : null;
export const Notice = ({ tone = "warn", children }) => <div className={cx("rounded-lg border px-3 py-2.5 text-sm", tone === "warn" ? "border-[#463925] bg-[#242016] text-[#e5c78e]" : tone === "ok" ? "border-[#2c4534] bg-[#172019] text-[#a4d9ae]" : "border-[#383046] bg-[#1d1a25] text-[#c0b4ff]")}>{children}</div>;
export const Skeleton = ({ className = "h-20" }) => <div className={cx("skeleton", className)} />;

export const Field = ({ label, hint, error, children, className }) => (
  <label className={cx("block text-xs", className)}><span className="mb-1.5 block font-medium text-[#a8a9b1]">{label}</span>{children}{error ? <span role="alert" className="mt-1 block text-[11px] text-bad">{error}</span> : hint && <span className="mt-1 block text-[11px] text-dim">{hint}</span>}</label>
);
const inputCls = "w-full rounded-[7px] border border-line2 bg-[#111214] px-2.5 py-2 text-sm text-[#e5e5e9] placeholder:text-[#676a74] transition focus:border-[#7466bb] focus:outline-none focus:ring-2 focus:ring-[#a693ff1b]";
export const Input = ({ className, ...p }) => <input {...p} className={cx(inputCls, className)} />;
export const Textarea = ({ className, ...p }) => <textarea {...p} className={cx(inputCls, "resize-y leading-relaxed", className)} />;
export const Select = ({ className, children, ...p }) => <select {...p} className={cx(inputCls, "cursor-pointer", className)}>{children}</select>;

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((msg, tone = "ok") => { const id = Math.random(); setItems((i) => [...i, { id, msg, tone }]); setTimeout(() => setItems((i) => i.filter((x) => x.id !== id)), 4500); }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="fixed bottom-5 right-5 z-50 flex w-80 flex-col gap-2">
        {items.map((t) => {
          const Icon = t.tone === "ok" ? CheckCircle2 : t.tone === "bad" ? XCircle : AlertTriangle;
          return <div key={t.id} className={cx("toast-in flex items-center gap-2.5 rounded-[10px] border bg-[#202125] px-3.5 py-2.5 text-[13px] text-[#e5e4ea] shadow-[0_15px_40px_#0008]", t.tone === "ok" ? "border-[#35523e]" : t.tone === "bad" ? "border-[#5b3139]" : "border-[#4a3b25]")}>
            <Icon size={16} className={t.tone === "ok" ? "text-ok" : t.tone === "bad" ? "text-bad" : "text-warn"} />{t.msg}</div>;
        })}
      </div>
    </ToastCtx.Provider>
  );
}
export const PageHead = ({ title, sub, eyebrow, children }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div>
      {eyebrow && <div className="text-[10px] font-semibold uppercase tracking-[.13em] text-[#85818e]">{eyebrow}</div>}
      <h1 className="mb-1 mt-1 text-2xl font-semibold leading-tight tracking-[-.04em]">{title}</h1>{sub && <p className="max-w-2xl text-[13px] text-mute">{sub}</p>}
    </div>
    <div className="flex items-center gap-2">{children}</div>
  </div>
);

/** Accessible modal: Escape / backdrop click closes, focus stays inside the dialog markup. */
export function Modal({ title, description, onClose, children, className }) {
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#070708]/80 p-3 backdrop-blur-sm sm:p-5" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cx("max-h-full w-full max-w-[540px] overflow-y-auto rounded-[14px] border border-[#373940] bg-panel p-4 shadow-[0_30px_100px_#000a] sm:p-5", className)}>
        <div className="mb-4 flex items-start justify-between gap-4 border-b border-line pb-4">
          <div><h2 className="text-[15px] font-semibold">{title}</h2>{description && <p className="mt-1 text-xs text-mute">{description}</p>}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[7px] border border-line2 bg-panel2 text-[#aaa] transition hover:text-white"><X size={14} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
