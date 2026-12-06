"use client";
import { api, useLoad } from "@/components/api";
import { useApp } from "@/components/shell";
import { Card, CardHead, Badge, PageHead, Skeleton, ErrorBox } from "@/components/ui";

const Row = ({ label, ok, children, warn }) => <div className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0"><Badge tone={ok ? "ok" : warn ? "warn" : "bad"}>{ok ? "ready" : warn ? "limited" : "missing"}</Badge><div className="flex-1"><div className="text-sm font-medium">{label}</div><div className="text-xs text-mute">{children}</div></div></div>;

export default function Settings() {
  const { user } = useApp();
  const { data: s, loading, error } = useLoad(() => api("/settings/status"), []);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHead title="Settings" sub="Integration status. All keys live in server environment variables (see .env.example) and are never sent to the browser." />
      <ErrorBox error={error} />
      {loading || !s ? <Skeleton className="h-64" /> : <>
        <Card className="mb-4"><CardHead title="Integrations" />
          <Row label="LLM provider" ok={s.llm.configured} warn>{s.llm.configured ? `${s.llm.provider} · ${s.llm.model}` : "No LLM_API_KEY — analysis, scripts, direction and adaptation use deterministic evidence-only generators and are labelled “heuristic”."}</Row>
          <Row label="Gnani.ai Text-to-Speech" ok={s.gnani.configured} warn>{s.gnani.configured ? `Live API · ${s.gnani.baseUrl} · default model ${s.gnani.model}` : "GNANI_API_KEY not set — the clearly-labelled MOCK voice provider is used. Mock audio is not Gnani.ai output."}</Row>
          <Row label="ElevenLabs Text-to-Speech" ok={s.elevenlabs?.configured} warn>{s.elevenlabs?.configured ? `Live API · ${s.elevenlabs.baseUrl} · default model ${s.elevenlabs.model}` : "ELEVENLABS_API_KEY not set — ElevenLabs is unavailable in Voice Studio."}</Row>
          <Row label="Default voice provider" ok={s.voice?.defaultProvider !== "mock"} warn>{s.voice?.defaultProvider === "mock" ? "None configured — the labelled MOCK voice is used." : `${s.voice?.defaultProvider === "elevenlabs" ? "ElevenLabs" : "Gnani.ai"} (change with VOICE_PROVIDER; you can still pick either per generation in Voice Studio)`}</Row>
          <Row label="GitHub API" ok={s.github.tokenConfigured} warn>{s.github.tokenConfigured ? "Token configured (private repos and higher rate limits)." : "No GITHUB_TOKEN — public repositories only, 60 requests/hour."}</Row>
          <Row label="FFmpeg" ok={s.ffmpeg.available}>{s.ffmpeg.version || "FFmpeg could not be executed."}</Row>
          <Row label="Playwright browser agent" ok={s.playwright.available}>{s.playwright.available ? "Chromium installed." : s.playwright.hint}</Row>
          <Row label="Storage" ok>{s.storage.driver === "s3" ? "S3-compatible object storage (files mirrored from local work dir)" : "Local disk (STORAGE_DIR)"}</Row>
        </Card>
        <Card className="mb-4"><CardHead title="Security & limits" />
          <Row label="SSRF protection" ok={s.secrets.ssrfProtection}>{s.secrets.ssrfProtection ? "Private, loopback and link-local targets are blocked." : "ALLOW_PRIVATE_TARGETS=true — disable this in production."}</Row>
          <Row label="APP_SECRET" ok={s.secrets.appSecretConfigured}>{s.secrets.appSecretConfigured ? "Used to encrypt temporary walkthrough credentials." : "Not set — a development default is used. Set a long random value in production."}</Row>
          <Row label="Resource limits" ok>Upload ≤ {s.limits.maxUploadMB} MB · {s.limits.maxConcurrentRenders} concurrent render(s) · videos ≤ {s.limits.maxVideoSeconds}s</Row>
        </Card></>}
      <Card><CardHead title="Account" /><div className="px-4 py-3 text-sm">{user?.name} · <span className="text-mute">{user?.email}</span></div></Card>
    </div>
  );
}
