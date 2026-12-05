import "./globals.css";
import { Shell } from "@/components/shell";

export const metadata = {
  title: "DemoForge — AI project demo video studio",
  description: "Turn repositories, live sites and recordings into polished product demo videos.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
