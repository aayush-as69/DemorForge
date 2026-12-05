# DemoForge — AI-powered project demo video studio

DemoForge turns GitHub repositories, deployed websites and uploaded media into polished product demo videos:
**import → analyze → script → voiceover (Gnani.ai) → capture footage → direct → edit → export for YouTube / LinkedIn / Reels**.

> ### Stack note (read this first)
> The brief asked for React + Vite + FastAPI + SQLAlchemy/Alembic. This project is built for a platform that runs
> **Next.js (App Router) + PostgreSQL via Drizzle ORM**, so the same architecture is implemented in **JavaScript/JSX only (no TypeScript)**:
>
> | Brief | Implemented as |
> |---|---|
> | React + Vite frontend | React 19 + Next.js App Router, JSX, Tailwind CSS v4 utility classes with design tokens in `globals.css` (lucide icons) |
> | FastAPI REST backend | Next.js route handler with a small router (`src/server/lib/http.js`), validation (`validate.js`) and auth |
> | SQLAlchemy + Alembic | Drizzle ORM + drizzle-kit migrations (`drizzle/`) |
> | Python services (`github_service.py` …) | Same modules, same names, in `src/server/services/*.js` |
> | Background processing | In-process job runner with DB-persisted state (`src/server/lib/jobs.js`) |
> | MoviePy | Not needed — all rendering is done directly with FFmpeg |
>
> Everything else (FFmpeg, Playwright, Gnani.ai TTS, GitHub API, Web Audio / MediaRecorder) is used as specified.

## What is real, what is labelled

* **Gnani.ai TTS** uses the documented REST API (`POST https://api.vachana.ai/api/v1/tts/inference`, header `X-API-Key-ID`, models `timbre-v3.0` / `timbre-v2.5`, the official voice catalogue, speed ranges 0.8–1.2 / 0.85–1.15, 2048-char chunking, 429 back-off). Without `GNANI_API_KEY` a **MOCK** provider (tone blips timed to the text) is used and is labelled MOCK in the UI, history, timeline and export metadata. It is never presented as Gnani output. If a key is set and Gnani returns an error, the error is shown — it never silently falls back to mock. *The live Gnani endpoint was tested only with mocked HTTP responses (no key was available).*
* **LLM**: any OpenAI-compatible API or Anthropic (`LLM_PROVIDER`). Without a key, deterministic evidence-only generators are used and results are labelled `heuristic`. Features without evidence (a source file or captured page) are dropped from analyses.
* **Subtitles** are *aligned* (narration text spread across the measured voiceover duration), not ASR-transcribed; timings are editable.
* **Rendering** is real FFmpeg (H.264 + AAC MP4). Job progress comes from FFmpeg's `-progress` output; a job is only "completed" after the output file has been probed and verified. Transitions are `cut` and `fade` (dip to/from the background colour). Highlight styles are `outline` and `spotlight` (dimming). Blur-behind-focus and animated overlay images are **not** implemented.
* **Browser agent** uses Playwright/Chromium. It was tested end-to-end against a local test site (inspect, plan, login with test account, record, broken-link detection).

## Features

Dashboard · Projects (search/filter/sort) · GitHub / live-site / manual import · AI Analyzer (editable, evidence-backed) · Script Studio (6 formats, tones, reorder/add/delete/regenerate, approval gate) · Voice Studio (Gnani voices/languages/speed, preview, per-scene generation, history, download) · Website Walkthrough (AI plan → approval → Playwright recording, credentials consent, SSRF/domain restrictions, safety blocklist) · Story Director (editable direction plan using only verified, captured UI elements) · Recordings (getDisplayMedia + MediaRecorder, mic + Web Audio level meter, pause/resume, screenshots, upload by scene) · Assets · Subtitle Studio (+SRT) · Timeline Video Editor (drag-reorder, resize, split, trim, mute/volume, undo/redo, 7 tracks, live preview) · Templates (6) · Multi-platform adaptation & Export Center (YouTube, LinkedIn, Reels, Shorts, Square, Custom) · Settings/integration status.

## Install & run

Requirements: Node 22+, PostgreSQL 14+. FFmpeg/FFprobe are installed via npm (`ffmpeg-static`, `@ffprobe-installer/ffprobe`).

```bash
npm install
npx playwright install chromium          # browser agent
# Linux only, if Chromium fails to start:  npx playwright install-deps chromium
cp .env.example .env                      # then edit
npx drizzle-kit push                      # or apply SQL from ./drizzle
npm run dev                               # http://localhost:3000
```

### Windows PowerShell

```powershell
npm install
npx playwright install chromium
Copy-Item .env.example .env
# create the database (psql must be on PATH)
psql -U postgres -c "CREATE DATABASE app_db;"
npx drizzle-kit push
npm run dev
# production
npm run build; npm run start
```

### Database

`DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/app_db`. Schema: `src/db/schema.js`. Migrations: `npx drizzle-kit generate` (creates SQL in `drizzle/`), `npx drizzle-kit push` to apply directly.

### Environment

See `.env.example` — `APP_SECRET` (encrypts temporary walkthrough credentials), `LLM_*`, `GITHUB_TOKEN`, `GNANI_API_KEY`, `STORAGE_*`/`S3_*`, limits. Secrets are only read server-side.

## Tests

```bash
npm test      # node:test — requires DATABASE_URL (loaded from .env), FFmpeg and Playwright Chromium
```

Covers: authentication, permission checks, SSRF/security helpers, GitHub import (mocked GitHub API), project analysis (no fabricated features), script generation, Gnani.ai integration (mocked HTTP), audio storage, upload validation & screen-recording upload, browser automation + website walkthrough recording (real Chromium against a local site), story direction, subtitles, platform adaptation, real FFmpeg rendering, cancellation, export download.

## Security model

Scrypt password hashing, HttpOnly SameSite=Lax session cookies, Origin check on mutating requests, ownership checks on every project-scoped resource, rate limiting (global, per-route, auth), magic-byte upload validation + size limits, no SVG uploads, `nosniff` + `sandbox` CSP on served files, storage-key traversal protection, FFmpeg invoked with argument arrays only (no shell) and clamped/validated values, render limits (scenes, duration, resolution, concurrency), SSRF protection (DNS-resolved public IPs only, re-validated on each redirect and every browser request), browser agent: approved-domain navigation only, isolated non-persistent contexts, popups closed, downloads blocked, no purchases/payments/destructive clicks or form submission (except an explicitly approved login), CAPTCHA detection stops the run, credentials AES-256-GCM encrypted and deleted after the run, repository code is never executed, repo/site/LLM content is treated as untrusted data (delimited in prompts; plans validated against what was actually discovered).

## Storage

`STORAGE_DRIVER=local` (default, `./storage`) or `s3` (any S3-compatible endpoint). With S3, files are processed on local disk and mirrored to the bucket; missing local files are restored on demand. *The S3 driver has not been exercised against a live bucket.*

## Deployment

* Run `npm run build && npm run start` behind HTTPS; set `APP_SECRET`, keep `ALLOW_PRIVATE_TARGETS=false`.
* Persist `STORAGE_DIR` (or use S3) and PostgreSQL.
* The job runner is in-process: run a single instance (jobs interrupted by a restart are marked failed and can be retried). For horizontal scaling move `jobs.js` to a queue worker.
* Chromium needs its system libraries on Linux (`npx playwright install-deps chromium`).
* Reverse proxies must allow long requests (inspection and voiceover calls can take 30–120 s) and pass `x-forwarded-host`/`x-forwarded-proto`.

API documentation: [docs/API.md](docs/API.md).
