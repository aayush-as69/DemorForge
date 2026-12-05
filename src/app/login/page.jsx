"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Clapperboard } from "lucide-react";
import { api } from "@/components/api";
import { Btn, Input, Field, ErrorBox } from "@/components/ui";

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState("login");
  const [f, setF] = useState({ email: "", password: "", name: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { await api(`/auth/${mode === "login" ? "login" : "register"}`, { method: "POST", body: f }); router.replace("/"); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="login-bg grid min-h-screen place-items-center px-5">
      <form onSubmit={submit} className="w-full max-w-[380px] rounded-[15px] border border-[#393545] bg-[#18191def] p-6 shadow-[0_30px_90px_#0008]">
        <div className="flex items-center gap-3 pb-5"><span className="brand-mark grid h-7 w-7 place-items-center rounded-[9px] text-[#14131b]"><Clapperboard size={15} strokeWidth={2.5} /></span><span className="text-base font-bold tracking-[-.045em]">Demo<span className="font-normal text-[#88838e]">Forge</span></span></div>
        <h1 className="mb-1.5 text-xl font-semibold tracking-[-.04em]">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="mb-5 text-xs leading-relaxed text-mute">{mode === "login" ? "Sign in to your studio." : "Create your account to start producing demo videos."}</p>
        <div className="space-y-3">
          {mode === "register" && <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" /></Field>}
          <Field label="Email"><Input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" /></Field>
          <Field label="Password" hint={mode === "register" ? "At least 8 characters" : undefined}><Input type="password" required minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete={mode === "login" ? "current-password" : "new-password"} /></Field>
          <ErrorBox error={err} />
          <Btn variant="primary" size="lg" className="w-full" loading={busy} type="submit">{mode === "login" ? "Sign in" : "Create account"}</Btn>
        </div>
        <button type="button" className="mt-4 w-full text-center text-xs text-[#b8aaff] hover:text-[#d6ccff]" onClick={() => { setMode(mode === "login" ? "register" : "login"); setErr(""); }}>{mode === "login" ? "No account? Register" : "Have an account? Sign in"}</button>
      </form>
    </div>
  );
}
