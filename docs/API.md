# DemoForge REST API

Base path `/api`. JSON in/out. Authentication: `df_session` HttpOnly cookie from `/auth/login` or `/auth/register`.
Errors: `{ "error": string, "code": string, "details"?: any }` with HTTP 400/401/403/404/409/413/415/422/429/5xx.
Long operations return a **job** (`GET /jobs/:id` for status/progress/log).

| Method & path | Purpose |
|---|---|
| POST `/auth/register` `/auth/login` `/auth/logout`, GET `/auth/me` | Authentication |
| GET `/dashboard` | Totals, recent projects/exports, drafts, running jobs |
| GET/POST `/projects`, GET/PUT/DELETE `/projects/:id` | Project CRUD (`q`, `source`, `sort`, `order` filters) |
| POST `/projects/import/github` `{url}` | Fetch metadata, README, tree, key files, extract evidence |
| POST `/projects/import/website` `{url}` | SSRF-checked fetch of a live site |
| POST `/projects/:id/analyze`, GET/PUT `/projects/:id/analysis` | AI analysis; edit/approve |
| GET `/script/options`; GET/POST `/projects/:id/scripts` | List / generate script |
| GET/PUT/DELETE `/scripts/:id`, POST `/scripts/:id/approve` `/regenerate`, POST `/scripts/:id/scenes/:sceneId/regenerate` | Edit, approve (edits reset approval), regenerate |
| GET `/voice/catalog`; POST `/voice/preview` | Gnani models/voices/languages; audio preview (WAV) |
| POST `/scripts/:id/voiceover` `{voice,model,language,speed,sceneIds?}` | Per-scene TTS (script must be approved) |
| GET `/scripts/:id/voiceovers`; PUT `/voiceovers/:id/activate` | History, choose active take |
| GET/POST `/projects/:id/assets` (multipart `file`,`kind`,`sceneId?`), PUT/DELETE `/assets/:id`, GET `/assets/:id/file[?download=1]` | Assets, Range-capable file streaming |
| GET `/playwright/status`; GET/POST `/projects/:id/walkthroughs`; GET `/walkthroughs/:id`; PUT `/walkthroughs/:id/plan`; POST `/walkthroughs/:id/approve` `/run` | Browser-agent workflow (inspect → plan → approve → run job) |
| GET/POST `/projects/:id/drafts`; GET/PUT/DELETE `/drafts/:id`; POST `/drafts/:id/approve` `/split` | Video drafts (timeline JSON) |
| POST `/drafts/:id/subtitles/generate`; GET `/drafts/:id/srt` | Captions / SRT |
| POST `/drafts/:id/director`; PUT `/drafts/:id/direction`; POST `/drafts/:id/direction/apply` | AI director plan, approvals, apply |
| GET `/platforms`; GET/POST `/drafts/:id/versions`; PUT/DELETE `/versions/:id` | Platform adaptations |
| POST `/exports` `{draftId, master?, versionIds?, resolution?}` | Queue render jobs (draft must be approved) |
| GET `/jobs`, GET `/jobs/:id`, POST `/jobs/:id/cancel` `/retry`, DELETE `/jobs/:id` | Job control |
| GET `/templates`, GET `/settings/status`, GET `/api/health` | Misc |
