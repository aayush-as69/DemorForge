<div align="center">

# DemoForge

**Turn a GitHub repo, a live site, or a screen recording into a polished product demo video — with AI.**

`import → analyze → script → voiceover → capture → direct → edit → export`

![Next.js](https://img.shields.io/badge/Next.js-App_Router-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14+-4169E1?logo=postgresql&logoColor=white)
![Drizzle](https://img.shields.io/badge/Drizzle-ORM-C5F74F?logo=drizzle&logoColor=black)
![FFmpeg](https://img.shields.io/badge/FFmpeg-rendering-007808?logo=ffmpeg&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-browser_agent-2EAD33?logo=playwright&logoColor=white)
![Node](https://img.shields.io/badge/Node-22+-5FA04E?logo=nodedotjs&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-yellow.svg)

[Overview](#overview) · [Quick start](#quick-start) · [Features](#features) · [Configuration](#configuration) · [Architecture](#architecture) · [API](docs/API.md) · [Deployment](#deployment) · [Troubleshooting](#troubleshooting)

</div>

---

## Overview

DemoForge is a self-hostable studio that turns **evidence** — a repository, a deployed site, or your own recordings — into a finished product demo video. Every step is reviewable: AI proposes, you edit and approve, and nothing is rendered until you sign off.

```mermaid
flowchart LR
  A[Import<br/>repo / site / manual] --> B[Analyze<br/>evidence only]
  B --> C[Script<br/>approve gate]
  C --> D[Voiceover<br/>Gnani.ai]
  C --> E[Capture<br/>walkthrough / recorder]
  D --> F[Direct + Subtitles]
  E --> F
  F --> G[Edit<br/>7-track timeline]
  G --> H[Export<br/>FFmpeg MP4]
```

**Design principles**

- **Evidence first** — features that aren't found in the source are dropped, never invented.
- **Human in the loop** — analysis, script, walkthrough plan and draft each have an explicit approval step.
- **Honest labels** — mock voices and heuristic text are always marked as such (see [Honest by design](#honest-by-design)).
- **Safe by default** — SSRF protection, scoped sessions, sandboxed browser agent, no shell-invoked FFmpeg.

## Features

| Stage | What you get |
|---|---|
| **Import** | GitHub repository, live website, or manual project — all with evidence extraction. Repository code is never executed. |
| **AI Analyzer** | Editable, evidence-backed project analysis. Features without evidence are dropped, not invented. |
| **Script Studio** | 6 formats and multiple tones; reorder, add, delete and regenerate scenes; approval gate before voiceover. |
| **Voice Studio** | [Gnani.ai](https://docs.gnani.ai/api/TTS/tts-inference) TTS — models, voices, languages, speed, preview, per-scene generation, take history. |
| **Website Walkthrough** | AI plan → your approval → Playwright records the real site. Approved domains only, SSRF-safe, credentials encrypted and deleted after the run. |
| **Story Director** | Editable direction plan using only UI elements that were actually captured. |
| **Recordings & Assets** | In-browser screen recorder (mic, level meter, pause/resume, screenshots) plus uploads assignable to scenes. |
| **Subtitles** | Aligned captions with editable timings and SRT export. |
| **Video Editor** | 7-track timeline: drag, resize, split, trim, mute/volume, undo/redo, live preview. |
| **Templates** | 6 visual templates with live preview. |
| **Export Center** | One master adapted for YouTube, LinkedIn, Reels, Shorts, Square or a custom ratio; real FFmpeg H.264 + AAC MP4 with live progress. |

## Quick start

| Requirement | Version | Notes |
|---|---|---|
| Node.js | 22+ | |
| PostgreSQL | 14+ | Any reachable instance; set via `DATABASE_URL` |
| FFmpeg / FFprobe | — | Bundled through npm, nothing to install |
| Chromium | — | Installed with Playwright (only needed for the website walkthrough agent and tests) |

```bash
git clone https://github.com/aayush-as69/demorforge.git
cd demorforge

npm install
npx playwright install chromium     # browser agent (Linux: add `npx playwright install-deps chromium`)

cp .env.example .env                # set DATABASE_URL and APP_SECRET at minimum
createdb app_db                     # or: psql -U postgres -c "CREATE DATABASE app_db;"
npm run db:push                     # create tables

npm run dev                         # http://localhost:3000
```

Register an account on the login page and create your first project. With no API keys configured the app still works end to end, using clearly labelled fallbacks (see [Honest by design](#-honest-by-design)).

<details>
<summary><b>Windows PowerShell</b></summary>

```powershell
npm install
npx playwright install chromium
Copy-Item .env.example .env
psql -U postgres -c "CREATE DATABASE app_db;"
npm run db:push
npm run dev
```
</details>

## Configuration

Copy `.env.example` to `.env`. Secrets are only ever read server-side.

| Variable | Required | Purpose |
|---|:-:|---|
| `DATABASE_URL` | ✅ | PostgreSQL connection string (also used by `db:push`). |
| `APP_SECRET` | ✅ in prod | Encrypts temporary walkthrough credentials (AES-256-GCM). **The server refuses to start in production** if it is missing, a placeholder, or shorter than 32 characters. Generate: `openssl rand -base64 48`. |
| `TRUSTED_PROXY_COUNT` | – | Reverse proxies in front of the app whose `X-Forwarded-*` headers are trusted (default `0`). Set `1` behind one proxy/load balancer. Required for correct per-client rate limiting and HTTPS detection behind a proxy. |
| `LLM_PROVIDER` / `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` | – | `openai` (any OpenAI-compatible API) or `anthropic`. Without a key, deterministic evidence-only generators run and results are labelled `heuristic`. |
| `GNANI_API_KEY` / `GNANI_BASE_URL` / `GNANI_MODEL` | – | Real Gnani.ai voices. |
| `ELEVENLABS_API_KEY` / `ELEVENLABS_MODEL` / `ELEVENLABS_BASE_URL` | – | Real ElevenLabs voices (default model `eleven_multilingual_v2`). Use either or both; choose per generation in Voice Studio. |
| `VOICE_PROVIDER` | `auto` | Default provider: `auto` (first key found), `gnani` or `elevenlabs`. With no key at all a labelled **MOCK** voice is used. |
| `GITHUB_TOKEN` | – | Higher rate limits and private repos. |
| `STORAGE_DRIVER` | – | `local` (default, `./storage`) or `s3`. |
| `STORAGE_DIR`, `S3_*` | – | Local path, or bucket / region / endpoint / keys for S3-compatible storage (MinIO, R2, Spaces). |
| `MAX_UPLOAD_MB`, `MAX_CONCURRENT_UPLOADS`, `MAX_CONCURRENT_RENDERS`, `MAX_VIDEO_SECONDS` | – | Resource limits (500 / 3 / 1 / 900 by default). Invalid values (e.g. `abc`, `0`) stop startup instead of silently disabling a limit. |
| `ALLOW_PRIVATE_TARGETS` | – | Disables SSRF protection when `true` (local testing only). **Startup fails if set in production.** |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` / `npm start` | Production build / serve |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` over JS/JSX |
| `npm run db:push` | Sync the Drizzle schema to `DATABASE_URL` (development) |
| `npm run db:migrate` | Apply versioned SQL migrations from `drizzle/` (production) |
| `npm run db:generate` | Generate a new SQL migration after editing `src/db/schema.js` |
| `npm test` | Run the full test suite (see below) |

Generate SQL migrations with `npx drizzle-kit generate` (output in `drizzle/`).

## Architecture

```
src/
├─ app/            Next.js App Router pages (one route per studio) + /api catch-all route
├─ components/     Design system (studio-ui, ui), app shell, import dialog
├─ server/
│  ├─ api/          REST handlers (auth, projects, scripts, voice, drafts, exports, …)
│  ├─ services/     github, analysis, script, voice, browser agent, render, subtitles, …
│  └─ lib/          router, validation, auth, rate limiting, SSRF guard, job runner, storage
└─ db/             Drizzle schema
tests/             node:test suites (API, content, core, render)
docs/API.md        REST reference
```

- **Stack:** React 19 + Next.js (App Router, JavaScript/JSX), Tailwind CSS v4 with design tokens in `globals.css`, lucide icons, PostgreSQL via Drizzle ORM.
- **API:** a small router and validation layer behind `src/app/api/[...path]/route.js`. Long operations return a **job** — poll `GET /api/jobs/:id`.
- **Jobs:** an in-process runner with DB-persisted state. Jobs interrupted by a restart are marked failed and can be retried.
- **Rendering:** FFmpeg driven directly with argument arrays. Progress comes from `-progress`; a job only completes after the output file is probed and verified.

## Honest by design

DemoForge labels anything that isn't the real thing:

- **Voice:** without `GNANI_API_KEY` or `ELEVENLABS_API_KEY` the MOCK provider (tone blips timed to the text) is used and labelled in the UI, history, timeline and export metadata. If a key is set and Gnani errors, the error is shown — it never silently falls back to mock.
- **AI text:** without an LLM key, results are labelled `heuristic` and only use evidence found in the source.
- **Subtitles** are *aligned* to the measured voiceover duration, not ASR-transcribed.
- **Rendering:** transitions are `cut` and `fade`; highlights are `outline` and `spotlight`. Blur-behind-focus and animated overlay images are not implemented.

## Security

- **Auth & sessions:** scrypt password hashing · random session tokens (only hashes stored) · HttpOnly, SameSite=Lax cookies (`Secure` over HTTPS) · expired sessions purged hourly · per-account login throttle in addition to per-client limits.
- **Secrets & config:** production refuses to start with a missing/placeholder/short `APP_SECRET`, with `ALLOW_PRIVATE_TARGETS=true`, or with invalid numeric limits. All environment variables are validated at startup.
- **Request trust:** `X-Forwarded-*` headers are ignored unless `TRUSTED_PROXY_COUNT` says a proxy is in front; the right-most proxy-appended address is used for rate limiting, never the client-supplied left-most one. Cross-site writes are blocked via `Sec-Fetch-Site` and `Origin` checks.
- **SSRF:** public addresses only. IPv4/IPv6 classification normalises every spelling (IPv4-mapped incl. hex form, NAT64, 6to4, Teredo, ULA, link-local, multicast, documentation ranges). Server-side fetches validate the resolved IP **at connect time**, so DNS answers can't change between check and use. The browser agent re-validates every request (no caching) and tears the session down if a response came from a private address.
- **Uploads:** magic-byte validation, no SVG, hard byte cap enforced while the body streams (so chunked/lying `Content-Length` can't exhaust memory), concurrent-upload gate, per-kind size limits.
- **Approvals:** exports require the master draft **and** each selected platform version to be approved. Editing a version, or changing its draft, resets approval; the render job re-checks before it starts.
- **Browser agent:** approved domains only, isolated contexts, blocked downloads, no payments or destructive actions, CAPTCHA stop; repository, site and LLM content is treated as untrusted data.
- **Hardening:** global security headers (CSP, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production) · sandbox CSP on served media · storage-key traversal protection · FFmpeg never invoked through a shell · ownership checks on every project-scoped resource.

## Testing

```bash
npm test    # needs DATABASE_URL in .env, a migrated database, and Playwright Chromium
```

Covers authentication and permissions, SSRF helpers, GitHub import (mocked API), analysis (no fabricated features), script generation, Gnani integration (mocked HTTP), uploads, browser automation against a local test site, story direction, subtitles, platform adaptation, real FFmpeg rendering, cancellation and export download.

> The live Gnani endpoint and the S3 storage driver have only been tested against mocks / not against live services.

Browser journey: `npm run test:e2e` drives a production build in a real browser (sign-up, project, editor, sign-out). Editor logic (undo/redo, split, reorder) lives in `src/lib/timeline.js` and is unit-tested.

## Landing page

`public/landing/index.html` is a self-contained marketing page (no build step). The app serves it at `/welcome`; you can also open the file directly or host the folder on GitHub Pages, Netlify or any static host.

## Deployment

1. `npm run build && npm start` behind HTTPS.
2. Set a strong `APP_SECRET` (`openssl rand -base64 48`) and keep `ALLOW_PRIVATE_TARGETS=false` — the server exits on startup otherwise.
3. Apply schema with versioned migrations: `npm run db:migrate`. Persist PostgreSQL and `STORAGE_DIR` (or use S3).
4. Scale out by running more instances against the same database. Jobs live in PostgreSQL and are claimed with `FOR UPDATE SKIP LOCKED`, so no job runs twice; a crashed instance's jobs are marked failed after 30 s without a heartbeat (use Retry). Render concurrency (`MAX_CONCURRENT_RENDERS`) is per instance.
5. On Linux install Chromium's system libraries: `npx playwright install-deps chromium`.
6. Allow long requests at the proxy (analysis and voiceover can take 30–120 s) forward `x-forwarded-for` / `x-forwarded-host` / `x-forwarded-proto`, and set `TRUSTED_PROXY_COUNT=1` (or your proxy depth). Also enforce a request body limit at the proxy (e.g. `client_max_body_size 520m` in nginx) as a first line of defence against oversized uploads.

### Docker

```bash
export APP_SECRET=$(openssl rand -base64 48)
docker compose up --build        # app on :3000, PostgreSQL included; migrations run on start
```

The image bundles FFmpeg and Chromium. Health check: `GET /api/health`.

### Render

`render.yaml` is a Blueprint: **New + → Blueprint → pick this repo** creates the Docker web service (2 GB, persistent disk at `/data`) and a managed PostgreSQL database, and generates `APP_SECRET`. You are prompted for the LLM, Gnani and GitHub keys. To use S3 instead of a disk, remove the `disk` block and set `STORAGE_DRIVER=s3` with the `S3_*` variables.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Can't reach the server" on first load | PostgreSQL isn't running or `DATABASE_URL` is wrong. Fix `.env`, then reload. |
| `relation "users" does not exist` | Run `npm run db:push` against the same `DATABASE_URL`. |
| Tests fail immediately | Tests need a migrated database and `.env` (`npm test` loads it with `--env-file`). |
| Settings shows Playwright **missing** | `npx playwright install chromium` (Linux also: `npx playwright install-deps chromium`). |
| Voiceover sounds like beeps | No voice key (`GNANI_API_KEY` or `ELEVENLABS_API_KEY`) — the labelled MOCK provider is active. |
| Walkthrough refuses a URL | Private/loopback targets are blocked. For local testing only, set `ALLOW_PRIVATE_TARGETS=true`. |
| Sign-in fails with "Cross-origin request blocked" behind a proxy | Forward `x-forwarded-host` / `x-forwarded-proto` **and** set `TRUSTED_PROXY_COUNT=1` so they are honoured. |
| Server exits immediately in production | Read the message: it names the invalid setting (`APP_SECRET`, `ALLOW_PRIVATE_TARGETS`, a numeric limit, …). |

## Known limitations

- The rate limiter is in-process, so limits apply per instance; move it to Redis if you need exact global limits across replicas. The job queue itself is durable and multi-instance safe.
- The browser agent runs Chromium through a local filtering proxy that resolves names with the SSRF guard and connects to the validated address, which closes the DNS-rebinding window. Defence in depth still applies: run it on a host without access to internal networks.
- Multipart uploads are size-capped while streaming but parsed in memory (up to `MAX_UPLOAD_MB` per request, `MAX_CONCURRENT_UPLOADS` at once).
- The live Gnani endpoint and the S3 storage driver are only tested against mocks.
- Render transitions are `cut` and `fade`; highlights are `outline` and `spotlight`.

## Documentation

- [REST API reference](docs/API.md)
- [Environment template](.env.example)

## Contributing

1. Fork and create a feature branch.
2. Make your change; keep `npm run lint`, `npm run typecheck` and `npm test` green.
3. Open a pull request describing what changed and why.

## License

Released under the [MIT License](LICENSE).
