"use client";
import { useRouter } from "next/navigation";
import { LogOut, ShieldCheck } from "lucide-react";
import { api } from "@/components/api";
import { useApp } from "@/components/shell";
import { Btn, Notice, Card } from "@/components/ui";

export default function Profile() {
  const { user, projects } = useApp(); const router = useRouter();
  const initials = (user.name || user.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join("").toUpperCase();
  const signOut = async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); router.replace("/login"); };
  return (
    <div className="mx-auto max-w-2xl space-y-5 p-1">
      <div><h1 className="text-xl font-semibold">Profile</h1><p className="mt-1 text-xs text-mute">Your account on this DemoForge workspace.</p></div>
      <Card className="p-5">
        <div className="flex items-center gap-4">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#302c46] text-lg font-semibold text-[#c8bcff]">{initials}</span>
          <div className="min-w-0"><b className="block truncate text-base">{user.name || "Unnamed account"}</b><span className="block truncate text-xs text-mute">{user.email}</span></div>
          <Btn className="ml-auto" onClick={signOut}><LogOut size={14} /> Sign out</Btn>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 text-xs">
          <div><dt className="text-dim">Projects</dt><dd className="mt-0.5 text-sm font-semibold">{projects.length}</dd></div>
          <div><dt className="text-dim">Account ID</dt><dd className="mt-0.5 truncate font-mono text-[11px] text-mute">{user.id}</dd></div>
        </dl>
      </Card>
      <Notice tone="info"><ShieldCheck size={13} className="mr-1 inline" /> Changing your name, email or password, and password recovery, are not available yet. They need server support that this version does not include. To reset a password today, an administrator must update the database.</Notice>
    </div>
  );
}
