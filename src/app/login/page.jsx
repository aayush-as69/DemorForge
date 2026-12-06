"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clapperboard, Eye, EyeOff } from "lucide-react";
import { api } from "@/components/api";
import { Btn, Input, Field, ErrorBox, Notice } from "@/components/ui";

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState("login");
  const [f, setF] = useState({ email: "", password: "", name: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false); const [done, setDone] = useState(false);
  const [touched, setTouched] = useState({}); const [forgot, setForgot] = useState(false);
  const problems = {
    name: mode === "register" && !f.name.trim() ? "Enter your name." : "",
    email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email) ? "Enter a valid email address." : "",
    password: f.password.length < 8 ? "Use at least 8 characters." : "",
  };
  const bad = (k) => touched[k] && problems[k];
  const switchMode = () => { setMode(mode === "login" ? "register" : "login"); setErr(""); setTouched({}); setForgot(false); };
  const submit = async (e) => {
    e.preventDefault(); setTouched({ name: true, email: true, password: true }); setErr("");
    if (Object.values(problems).some(Boolean)) return;
    setBusy(true);
    try { await api(`/auth/${mode === "login" ? "login" : "register"}`, { method: "POST", body: f }); setDone(true); router.replace("/"); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <div className="login-bg grid min-h-screen place-items-center px-5">
      <form onSubmit={submit} noValidate className="w-full max-w-[380px] rounded-[15px] border border-[#393545] bg-[#18191def] p-6 shadow-[0_30px_90px_#0008]">
        <div className="flex items-center gap-3 pb-5"><span className="brand-mark grid h-7 w-7 place-items-center rounded-[9px] text-[#14131b]"><Clapperboard size={15} strokeWidth={2.5} /></span><span className="text-base font-bold tracking-[-.045em]">Demo<span className="font-normal text-[#88838e]">Forge</span></span></div>
        <h1 className="mb-1.5 text-xl font-semibold tracking-[-.04em]">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="mb-5 text-xs leading-relaxed text-mute">{mode === "login" ? "Sign in to your studio." : "Create your account to start producing demo videos."}</p>
        <div className="space-y-3">
          {mode === "register" && <Field label="Name" error={bad("name")}><Input value={f.name} onBlur={() => setTouched((t) => ({ ...t, name: true }))} aria-invalid={!!bad("name")} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" /></Field>}
          <Field label="Email" error={bad("email")}><Input type="email" value={f.email} onBlur={() => setTouched((t) => ({ ...t, email: true }))} aria-invalid={!!bad("email")} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" /></Field>
          <Field label="Password" error={bad("password")} hint={mode === "register" ? "At least 8 characters" : undefined}>
            <div className="relative">
              <Input type={show ? "text" : "password"} className="pr-10" value={f.password} onBlur={() => setTouched((t) => ({ ...t, password: true }))} aria-invalid={!!bad("password")} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete={mode === "login" ? "current-password" : "new-password"} />
              <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded text-mute hover:text-white">{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </div>
          </Field>
          {mode === "login" && <button type="button" onClick={() => setForgot((v) => !v)} className="text-xs text-[#b8aaff] hover:text-[#d6ccff]">Forgot password?</button>}
          {forgot && <Notice tone="info">Password recovery by email is not available in this version. If you run this server, reset the password by updating the user in the database, or register a new account.</Notice>}
          <ErrorBox error={err} />
          {done ? <div role="status" className="flex items-center justify-center gap-2 rounded-lg border border-[#2e4a38] bg-[#16241b] py-2.5 text-sm text-ok"><CheckCircle2 size={15} /> Signed in. Opening your studio…</div>
            : <Btn variant="primary" size="lg" className="w-full" loading={busy} type="submit">{mode === "login" ? "Sign in" : "Create account"}</Btn>}
        </div>
        <button type="button" className="mt-4 w-full text-center text-xs text-[#b8aaff] hover:text-[#d6ccff]" onClick={switchMode}>{mode === "login" ? "No account? Register" : "Have an account? Sign in"}</button>
        <a href="/welcome" className="mt-2 block text-center text-xs text-mute hover:text-white">What is DemoForge?</a>
      </form>
    </div>
  );
}
