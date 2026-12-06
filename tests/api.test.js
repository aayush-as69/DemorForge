import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { makePng, tmp, jsonReq } from "./helpers.js";
import { run, FFMPEG } from "../src/server/services/media_service.js";

let handle, users = {}, server, base;
const call = async (who, method, url, body) => {
  const res = await handle(jsonReq(method, `/api${url}`, body, who && users[who]?.cookie), url.split("?")[0]);
  const ct = res.headers.get("content-type") || "";
  return { status: res.status, headers: res.headers, json: ct.includes("json") ? await res.json() : null, res };
};
const upload = async (who, projectId, file, kind, name = "f", type = "application/octet-stream") => {
  const form = new FormData(); form.set("file", new Blob([file], { type }), name); form.set("kind", kind);
  const res = await handle(new Request(`http://localhost/api/projects/${projectId}/assets`, { method: "POST", headers: { cookie: users[who].cookie }, body: form }), `/projects/${projectId}/assets`);
  return { status: res.status, json: await res.json() };
};
const waitJob = async (who, id, ms = 120000) => { const t = Date.now(); for (;;) { const { json } = await call(who, "GET", `/jobs/${id}`); if (["completed", "failed", "cancelled"].includes(json.job.status)) return json.job; if (Date.now() - t > ms) throw new Error("job timeout"); await new Promise((r) => setTimeout(r, 400)); } };

before(async () => {
  process.env.ALLOW_PRIVATE_TARGETS = "true"; process.env.NODE_ENV = "test";
  ({ handle } = await import("../src/server/api/index.js"));
  server = http.createServer((req, res) => {
    const html = (b) => { res.setHeader("content-type", "text/html"); res.end(`<html><head><title>Demo App</title></head><body><nav><a href="/">Home</a> <a href="/about">About</a> <a href="/missing">Dead link</a></nav>${b}</body></html>`); };
    if (req.url === "/") return html(`<h1>Welcome to Demo App</h1><p>${"Lorem ipsum ".repeat(300)}</p><button>Buy now</button><input type="search" placeholder="Search docs"><a href="/login">Sign in</a>`);
    if (req.url === "/about") return html(`<h1>About us</h1><p>${"We build things. ".repeat(200)}</p>`);
    if (req.url === "/login" && req.method === "GET") return html(`<h1>Login</h1><form method="post" action="/login"><input name="email" type="email"><input name="password" type="password"><button type="submit">Sign in</button></form>`);
    if (req.url === "/login" && req.method === "POST") { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { if (b.includes("secret-pass")) { res.writeHead(302, { "set-cookie": "auth=1; Path=/", location: "/private" }); res.end(); } else html("<h1>Login</h1><p>Wrong</p><form method=post><input type=password name=password></form>"); }); return; }
    if (req.url === "/private") return /auth=1/.test(req.headers.cookie || "") ? html("<h1>Private dashboard</h1><p>Secret data</p>") : (res.writeHead(302, { location: "/login" }), res.end());
    res.statusCode = 404; res.end("nf");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${server.address().port}`;
  for (const n of ["a", "b"]) {
    const res = await handle(jsonReq("POST", "/api/auth/register", { email: `${n}${Date.now()}@test.dev`, password: "password123", name: n }), "/auth/register");
    assert.equal(res.status, 200); users[n] = { cookie: res.headers.get("set-cookie").split(";")[0], ...(await res.json()).user };
  }
});
after(async () => { server?.close(); (await import("../src/server/lib/jobs.js")).stopWorker(); }); // the poller would otherwise keep the DB pool (and the process) alive

test("authentication: protected routes, login/logout, bad credentials", async () => {
  assert.equal((await call(null, "GET", "/projects")).status, 401);
  assert.equal((await call("a", "GET", "/auth/me")).json.user.id, users.a.id);
  assert.equal((await call(null, "POST", "/auth/login", { email: users.a.email, password: "nope-nope-1" })).status, 401);
  const ok = await call(null, "POST", "/auth/login", { email: users.a.email, password: "password123" }); assert.equal(ok.status, 200);
  assert.match(ok.headers.get("set-cookie"), /HttpOnly/);
  assert.equal((await call(null, "POST", "/auth/register", { email: users.a.email, password: "password123" })).status, 409);
  const csrf = await handle(new Request("http://localhost/api/projects", { method: "POST", headers: { origin: "http://evil.com", host: "localhost", cookie: users.a.cookie, "content-type": "application/json" }, body: "{}" }), "/projects");
  assert.equal(csrf.status, 403);
});

test("permissions: users cannot see or touch each other's resources", async () => {
  const p = (await call("a", "POST", "/projects", { name: "Private" })).json.project;
  assert.equal((await call("b", "GET", `/projects/${p.id}`)).status, 404);
  assert.equal((await call("b", "DELETE", `/projects/${p.id}`)).status, 404);
  assert.equal((await call("b", "GET", `/projects/${p.id}/assets`)).status, 404);
  assert.equal((await call("b", "POST", `/projects/${p.id}/scripts`, {})).status, 404);
  assert.ok(!(await call("b", "GET", "/projects")).json.projects.some((x) => x.id === p.id));
  const png = await makePng(tmp("t.png"), 64, 64);
  const up = await upload("a", p.id, fs.readFileSync(png), "screenshot", "shot.png", "image/png"); assert.equal(up.status, 200);
  assert.equal((await call("b", "GET", `/assets/${up.json.asset.id}/file`)).status, 404);
  const own = await handle(new Request(`http://localhost/api/assets/${up.json.asset.id}/file`, { headers: { cookie: users.a.cookie, range: "bytes=0-9" } }), `/assets/${up.json.asset.id}/file`);
  assert.equal(own.status, 206); assert.equal((await own.arrayBuffer()).byteLength, 10);
  assert.equal((await upload("a", p.id, Buffer.from("<script>alert(1)</script>"), "screenshot", "x.png", "image/png")).status, 415);
  assert.equal((await upload("a", p.id, fs.readFileSync(png), "recording", "x.mp4", "video/mp4")).status, 415);
});

test("GitHub import endpoint rejects non-GitHub URLs", async () => {
  assert.equal((await call("a", "POST", "/projects/import/github", { url: "https://example.com/a/b" })).status, 400);
});

let ctx = {};
test("P0 pipeline: analyze → script → approve → voiceover (mock) → audio storage → draft → export MP4 → download", async () => {
  const p = (await call("a", "POST", "/projects", { name: "Pipeline", description: "A tool that tracks approvals for operations teams with a full audit history." })).json.project;
  ctx.project = p;
  assert.equal((await call("a", "POST", `/projects/${p.id}/scripts`, {})).status, 409); // needs analysis
  const an = await call("a", "POST", `/projects/${p.id}/analyze`, {}); assert.equal(an.status, 200); assert.equal(an.json.meta.generator, "heuristic");
  const edited = { ...an.json.analysis, problem: "Approvals get lost in chat threads.", audience: "Operations teams", usps: ["Complete audit history"] };
  assert.equal((await call("a", "PUT", `/projects/${p.id}/analysis`, { analysis: edited, approve: true })).json.meta.approvedAt !== null, true);
  const sc = await call("a", "POST", `/projects/${p.id}/scripts`, { format: "hackathon", tone: "friendly", targetSeconds: 60 }); assert.equal(sc.status, 200);
  const script = sc.json.script; assert.ok(script.scenes.length >= 4);
  assert.equal((await call("a", "POST", `/scripts/${script.id}/voiceover`, { voice: "Shivani" })).status, 409); // unapproved
  const edit = await call("a", "PUT", `/scripts/${script.id}`, { scenes: script.scenes.map((s, i) => (i === 0 ? { ...s, narration: "Approvals get lost in chat. Not anymore." } : s)) });
  assert.equal(edit.json.script.status, "draft");
  assert.equal((await call("a", "POST", `/scripts/${script.id}/approve`, {})).json.script.status, "approved");
  const vo = await call("a", "POST", `/scripts/${script.id}/voiceover`, { voice: "Shivani", model: "timbre-v3.0", language: "en-IN", speed: 1 });
  assert.equal(vo.status, 200); assert.equal(vo.json.provider, "mock"); assert.ok(vo.json.results.every((r) => r.ok && r.voiceover.isMock && r.voiceover.durationSec > 0));
  assert.equal((await call("a", "POST", `/scripts/${script.id}/voiceover`, { voice: "Nalini" })).status, 422); // voice from other model
  const hist = (await call("a", "GET", `/scripts/${script.id}/voiceovers`)).json.voiceovers; assert.equal(hist.length, script.scenes.length);
  const audio = await call("a", "GET", `/assets/${hist[0].assetId}/file`); assert.equal(audio.res.headers.get("content-type"), "audio/wav");
  // visuals
  const png = await makePng(tmp("v.png"), 1280, 720);
  const shot = await upload("a", p.id, fs.readFileSync(png), "screenshot", "dash.png", "image/png"); assert.equal(shot.status, 200);
  await call("a", "PUT", `/assets/${shot.json.asset.id}`, { sceneId: script.scenes[1].id });
  const d = await call("a", "POST", `/projects/${p.id}/drafts`, { scriptId: script.id, resolution: "1280x720", name: "Main" }); assert.equal(d.status, 200);
  const draft = d.json.draft; assert.ok(draft.timeline.scenes[1].visual.assetId === shot.json.asset.id && draft.timeline.scenes[0].voice.assetId);
  assert.equal((await call("a", "POST", `/exports`, { draftId: draft.id })).status, 409); // unapproved draft
  assert.equal((await call("a", "POST", `/drafts/${draft.id}/approve`, {})).status, 200);
  const ex = await call("a", "POST", `/exports`, { draftId: draft.id, resolution: "1280x720", master: true }); assert.equal(ex.status, 200);
  assert.equal((await call("b", "GET", `/jobs/${ex.json.jobs[0].id}`)).status, 404);
  const job = await waitJob("a", ex.json.jobs[0].id); assert.equal(job.status, "completed", job.error + job.log);
  assert.ok(job.result.size > 20_000 && job.result.mockVoiceover === true);
  const dl = await call("a", "GET", `/assets/${job.resultAssetId}/file?download=1`);
  assert.equal(dl.res.headers.get("content-type"), "video/mp4"); assert.match(dl.res.headers.get("content-disposition"), /attachment/);
  const buf = Buffer.from(await dl.res.arrayBuffer()); assert.equal(buf.subarray(4, 8).toString(), "ftyp");
  assert.equal((await call("b", "GET", `/assets/${job.resultAssetId}/file?download=1`)).status, 404);
  ctx = { ...ctx, draft, script };
  const srt = await call("a", "GET", `/drafts/${draft.id}/srt`); assert.match(await srt.res.text(), /-->/);
});

test("P2: director plan → approve → apply; platform versions → export YouTube/LinkedIn/Reels jobs", async () => {
  const { draft } = ctx;
  const dir = await call("a", "POST", `/drafts/${draft.id}/director`, { audience: "ops" }); assert.equal(dir.status, 200);
  const plan = dir.json.draft.direction.plan.map((x) => ({ ...x, status: "approved" }));
  await call("a", "PUT", `/drafts/${draft.id}/direction`, { plan });
  const ap = await call("a", "POST", `/drafts/${draft.id}/direction/apply`, {}); assert.equal(ap.json.draft.status, "draft");
  assert.equal((await call("a", "POST", `/drafts/${draft.id}/approve`, {})).status, 200);
  const vs = await call("a", "POST", `/drafts/${draft.id}/versions`, { platforms: ["youtube", "linkedin", "reels"] }); assert.equal(vs.status, 200);
  assert.deepEqual(vs.json.versions.map((v) => `${v.width}x${v.height}`), ["1920x1080", "1080x1080", "1080x1920"]);
  // render the small custom version for speed
  const cv = await call("a", "POST", `/drafts/${draft.id}/versions`, { platforms: ["custom"], custom: { width: 640, height: 360 } });
  const cvId = cv.json.versions[0].id;
  // a platform version must be approved on its own — the parent draft's approval does not cover it
  assert.equal(cv.json.versions[0].status, "draft");
  const blocked = await call("a", "POST", `/exports`, { draftId: draft.id, versionIds: [cvId] }); assert.equal(blocked.status, 409); assert.equal(blocked.json.code, "version_not_approved");
  assert.equal((await call("b", "PUT", `/versions/${cvId}`, { status: "approved" })).status, 404); // other users cannot approve it
  assert.equal((await call("a", "PUT", `/versions/${cvId}`, { status: "approved" })).status, 200);
  const ex = await call("a", "POST", `/exports`, { draftId: draft.id, versionIds: [cvId] }); assert.equal(ex.status, 200);
  const job = await waitJob("a", ex.json.jobs[0].id); assert.equal(job.status, "completed", job.error + job.log);
  assert.equal(job.result.width, 640);
  // editing a version resets its approval, so the modified content can't be exported under the old approval
  const verRow = (await call("a", "GET", `/drafts/${draft.id}/versions`)).json.versions.find((x) => x.id === cvId);
  assert.equal((await call("a", "PUT", `/versions/${cvId}`, { timeline: verRow.timeline })).json.version.status, "draft");
  assert.equal((await call("a", "POST", `/exports`, { draftId: draft.id, versionIds: [cvId] })).status, 409);
  // changing the master draft invalidates every version's approval; re-approve the draft afterwards
  await call("a", "PUT", `/versions/${cvId}`, { status: "approved" });
  await call("a", "PUT", `/drafts/${draft.id}`, { timeline: (await call("a", "GET", `/drafts/${draft.id}`)).json.draft.timeline });
  assert.equal((await call("a", "GET", `/drafts/${draft.id}/versions`)).json.versions.find((x) => x.id === cvId).status, "draft");
  assert.equal((await call("a", "POST", `/drafts/${draft.id}/approve`, {})).status, 200);
  // cancel + retry
  const slow = await call("a", "POST", `/exports`, { draftId: draft.id, resolution: "1280x720", master: true });
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal((await call("a", "POST", `/jobs/${slow.json.jobs[0].id}/cancel`)).status, 200);
  const cj = await waitJob("a", slow.json.jobs[0].id); assert.equal(cj.status, "cancelled"); assert.equal(cj.result, null);
  const rt = await call("a", "POST", `/jobs/${cj.id}/retry`); assert.equal(rt.status, 200);
  await call("a", "POST", `/jobs/${rt.json.job.id}/cancel`);
});

test("screen recording upload: browser WebM is validated and normalised to MP4", async (t) => {
  const webm = tmp("rec.webm");
  try { await run(FFMPEG, ["-y", "-f", "lavfi", "-i", "testsrc=s=320x240:r=15:d=2", "-c:v", "libvpx", "-b:v", "500k", webm]); } catch { return t.skip("libvpx unavailable"); }
  const res = await upload("a", ctx.project.id, fs.readFileSync(webm), "recording", "tab.webm", "video/webm");
  assert.equal(res.status, 200, JSON.stringify(res.json)); assert.equal(res.json.asset.mime, "video/mp4"); assert.ok(res.json.asset.durationSec > 1.5);
});

test("website walkthrough: SSRF block, inspect, plan, approval gates, credentials, recording, broken-link detection", async (t) => {
  process.env.ALLOW_PRIVATE_TARGETS = "false";
  const blocked = await call("a", "POST", `/projects/${ctx.project.id}/walkthroughs`, { url: base });
  assert.ok([400, 503].includes(blocked.status)); if (blocked.status === 503) return t.skip("Playwright browser not installed");
  assert.equal(blocked.json.code, "ssrf_blocked");
  process.env.ALLOW_PRIVATE_TARGETS = "true";
  const w = await call("a", "POST", `/projects/${ctx.project.id}/walkthroughs`, { url: base + "/" }); assert.equal(w.status, 200, JSON.stringify(w.json));
  const wt = w.json.walkthrough; assert.equal(wt.status, "planned");
  assert.ok(wt.inspection.pages.length >= 2 && wt.inspection.broken.some((b) => b.url.endsWith("/missing") && b.status === 404));
  assert.ok(wt.plan.workflows.length >= 1);
  assert.ok(!JSON.stringify(wt.plan).includes("Buy now"));
  assert.equal((await call("a", "POST", `/walkthroughs/${wt.id}/run`)).status, 409); // not approved
  assert.equal((await call("a", "POST", `/walkthroughs/${wt.id}/approve`, { useCredentials: true, username: "u", password: "p" })).status, 422); // no consent
  assert.equal((await call("b", "GET", `/walkthroughs/${wt.id}`)).status, 404);
  const ap = await call("a", "POST", `/walkthroughs/${wt.id}/approve`, { useCredentials: true, consentToCredentials: true, loginUrl: base + "/login", username: "me@x.com", password: "secret-pass" });
  assert.equal(ap.json.walkthrough.hasStoredCredentials, true); assert.ok(!JSON.stringify(ap.json).includes("secret-pass"));
  const runRes = await call("a", "POST", `/walkthroughs/${wt.id}/run`); assert.equal(runRes.status, 200);
  const job = await waitJob("a", runRes.json.job.id, 150000); assert.equal(job.status, "completed", job.error + "\n" + job.log);
  const done = (await call("a", "GET", `/walkthroughs/${wt.id}`)).json;
  assert.equal(done.walkthrough.hasStoredCredentials, false); // wiped after run
  const wf = done.walkthrough.results.workflows; assert.ok(wf.some((x) => x.status === "success" && x.videoAssetId));
  const vid = done.assets.find((a) => a.id === wf.find((x) => x.videoAssetId).videoAssetId); assert.equal(vid.mime, "video/mp4"); assert.ok(vid.durationSec > 2);
  const shots = done.assets.filter((a) => a.kind === "screenshot" && a.meta.source === "walkthrough"); assert.ok(shots.length >= 1 && shots[0].meta.elements.length > 0);
  // scene association
  assert.ok(done.walkthrough.results.sceneLinks.length >= 1);
});

test("uploads: oversized bodies are rejected while streaming, even without a Content-Length header", async () => {
  const prev = process.env.MAX_UPLOAD_MB; process.env.MAX_UPLOAD_MB = "1";
  try {
    const p = (await call("a", "POST", "/projects", { name: "Upload limits", description: "x" })).json.project;
    const form = new FormData(); form.set("kind", "recording"); form.set("file", new Blob([new Uint8Array(4 * 1024 * 1024)], { type: "video/mp4" }), "big.mp4");
    const enc = new Response(form); const ct = enc.headers.get("content-type");
    // chunked: no Content-Length, so only the byte counter can stop it
    const chunked = new Request(`http://localhost/api/projects/${p.id}/assets`, { method: "POST", headers: { cookie: users.a.cookie, "content-type": ct }, body: enc.body, duplex: "half" });
    assert.equal(chunked.headers.get("content-length"), null);
    const res = await handle(chunked, `/projects/${p.id}/assets`);
    assert.equal(res.status, 413); assert.equal((await res.json()).code, "too_large");
    // declared size over the limit is refused before reading any body
    const declared = new Request(`http://localhost/api/projects/${p.id}/assets`, { method: "POST", headers: { cookie: users.a.cookie, "content-type": ct, "content-length": String(50 * 1024 * 1024) }, body: "x" });
    assert.equal((await handle(declared, `/projects/${p.id}/assets`)).status, 413);
    // a non-multipart body is a 400, not a crash
    const bad = await handle(new Request(`http://localhost/api/projects/${p.id}/assets`, { method: "POST", headers: { cookie: users.a.cookie, "content-type": "application/json" }, body: "{}" }), `/projects/${p.id}/assets`);
    assert.equal(bad.status, 400);
  } finally { if (prev === undefined) delete process.env.MAX_UPLOAD_MB; else process.env.MAX_UPLOAD_MB = prev; }
});

test("auth: spoofed X-Forwarded-For cannot bypass the per-account login throttle", async () => {
  const email = `victim${Date.now()}@test.dev`;
  let last = 0;
  for (let i = 0; i < 12; i++) {
    const res = await handle(new Request("http://localhost/api/auth/login", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${i + 1}` }, body: JSON.stringify({ email, password: "wrong-password" }) }), "/auth/login");
    last = res.status;
  }
  assert.equal(last, 429);
});

test("voice providers: catalog lists both; an unconfigured provider is refused, never silently mocked", async () => {
  const cat = (await call("a", "GET", "/voice/catalog")).json;
  assert.deepEqual(cat.providers.map((p) => p.id), ["gnani", "elevenlabs"]);
  const eleven = cat.providers.find((p) => p.id === "elevenlabs");
  assert.equal(eleven.configured, false); assert.ok(eleven.models.length >= 3 && eleven.models[0].voices.length >= 1);
  assert.ok(cat.models.length && cat.languages.length); // original top-level shape is kept
  const refused = await call("a", "POST", "/voice/preview", { text: "Hello", voice: "21m00Tcm4TlvDq8ikWAM", provider: "elevenlabs" });
  assert.equal(refused.status, 400); assert.equal(refused.json.code, "elevenlabs_not_configured");
  assert.equal((await call("a", "POST", "/voice/preview", { text: "Hello", voice: "x", provider: "nope" })).status, 422);
  const mock = await call("a", "POST", "/voice/preview", { text: "Hello", voice: "Shivani" }); // no provider, no keys → labelled mock
  assert.equal(mock.status, 200);
});
