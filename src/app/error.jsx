"use client";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Btn, Empty } from "@/components/ui";

export default function Error({ error, reset }) {
  return (
    <div className="login-bg grid min-h-screen place-items-center p-5">
      <Empty icon={<TriangleAlert size={18} />} title="Something went wrong" hint={error?.message || "An unexpected error occurred. Your data is safe — try again."}>
        <div className="flex flex-wrap justify-center gap-2">
          <Btn size="sm" variant="primary" onClick={() => reset()}>Try again</Btn>
          <Link href="/"><Btn size="sm">Back to dashboard</Btn></Link>
        </div>
      </Empty>
    </div>
  );
}
