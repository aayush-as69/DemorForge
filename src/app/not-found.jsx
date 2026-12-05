import Link from "next/link";
import { Compass } from "lucide-react";
import { Btn, Empty } from "@/components/ui";

export const metadata = { title: "Not found · DemoForge" };
export default function NotFound() {
  return (
    <div className="login-bg grid min-h-screen place-items-center p-5">
      <Empty icon={<Compass size={18} />} title="Page not found" hint="That page doesn’t exist or has moved.">
        <Link href="/"><Btn size="sm" variant="primary">Back to dashboard</Btn></Link>
      </Empty>
    </div>
  );
}
