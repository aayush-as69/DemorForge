"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, useLoad, fmtTime } from "@/components/api";
import { useApp, NeedProject } from "@/components/shell";
import { Btn, Card, CardHead, Badge, Field, Select, Input, Notice, ErrorBox, PageHead, Empty, useToast } from "@/components/ui";

function Inner() {
  const { project } = useApp(); const toast = useToast();
  const assets = useLoad(() => api(`/projects/${project.id}/assets`), [project.id]);
  const scripts = useLoad(() => api(`/projects/${project.id}/scripts`), [project.id]);
  const scenes = scripts.data?.scripts?.[0]?.scenes || [];
  const [state, setState] = useState("idle"); // idle | recording | paused | stopped
  const [mic, setMic] = useState(false); const [sceneId, setSceneId] = useState(""); const [err, setErr] = useState("");
  const [secs, setSecs] = useState(0); const [level, setLevel] = useState(0); const [blob, setBlob] = useState(null); const [busy, setBusy] = useState("");
  const rec = useRef(null), stream = useRef(null), chunks = useRef([]), timer = useRef(null), live = useRef(null), raf = useRef(0), audioCtx = useRef(null);
  const supported = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia && typeof MediaRecorder !== "undefined";
  const cleanup = () => { clearInterval(timer.current); cancelAnimationFrame(raf.current); stream.current?.getTracks().forEach((t) => t.stop()); audioCtx.current?.close().catch(() => {}); audioCtx.current = null; };
  useEffect(() => cleanup, []);
  const start = async () => {
    setErr(""); setBlob(null); chunks.current = [];
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true, preferCurrentTab: false });
      let tracks = [...screen.getTracks()];
      if (mic) { try { const m = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); tracks.push(...m.getAudioTracks());
        const ctx = new AudioContext(); audioCtx.current = ctx; const an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(m).connect(an); const buf = new Uint8Array(an.frequencyBinCount);
        const tick = () => { an.getByteTimeDomainData(buf); let max = 0; for (const b of buf) max = Math.max(max, Math.abs(b - 128)); setLevel(Math.min(1, max / 64)); raf.current = requestAnimationFrame(tick); }; tick();
      } catch { toast("Microphone permission denied — recording without microphone", "warn"); } }
      const s = new MediaStream(tracks); stream.current = s;
      if (live.current) { live.current.srcObject = s; live.current.play().catch(() => {}); }
      const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(s, { mimeType: mime, videoBitsPerSecond: 4_000_000 }); rec.current = r;
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => { setBlob(new Blob(chunks.current, { type: "video/webm" })); setState("stopped"); cleanup(); setLevel(0); };
      screen.getVideoTracks()[0].onended = () => { if (r.state !== "inactive") r.stop(); };
      r.start(1000); setState("recording"); setSecs(0); timer.current = setInterval(() => setSecs((x) => (rec.current?.state === "recording" ? x + 1 : x)), 1000);
    } catch (e) { cleanup(); setErr(e.name === "NotAllowedError" ? "Screen capture permission was denied or cancelled. Choose a tab or window to share and allow access." : e.name === "NotFoundError" ? "No capture source was available." : `Could not start recording: ${e.message}`); setState("idle"); }
  };
  const pause = () => { if (state === "recording") { rec.current.pause(); setState("paused"); } else { rec.current.resume(); setState("recording"); } };
  const stop = () => rec.current?.state !== "inactive" && rec.current.stop();
  const upload = async (file, kind, name) => {
    const form = new FormData(); form.set("file", file, name); form.set("kind", kind); form.set("name", name); if (sceneId) form.set("sceneId", sceneId); form.set("meta", JSON.stringify({ source: "browser-recorder" }));
    return api(`/projects/${project.id}/assets`, { method: "POST", form });
  };
  const send = async () => { setBusy("up"); setErr(""); try { await upload(blob, "recording", `Recording ${new Date().toLocaleString()}.webm`); toast("Recording uploaded and converted to MP4"); setBlob(null); setState("idle"); assets.reload(true); } catch (e) { setErr(e.message); } finally { setBusy(""); } };
  const shot = async () => {
    const v = live.current; if (!v || !v.videoWidth) return toast("Start a capture first", "warn");
    const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d").drawImage(v, 0, 0);
    const b = await new Promise((r) => c.toBlob(r, "image/png")); setBusy("shot");
    try { await upload(b, "screenshot", `Screenshot ${new Date().toLocaleTimeString()}.png`); toast("Screenshot saved"); assets.reload(true); } catch (e) { setErr(e.message); } finally { setBusy(""); }
  };
  const recs = (assets.data?.assets || []).filter((a) => a.kind === "recording" || (a.kind === "screenshot" && a.sceneId));
  const assign = async (a, sid) => { await api(`/assets/${a.id}`, { method: "PUT", body: { sceneId: sid || null } }); assets.reload(true); };
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHead title="Recordings" sub="Record a browser tab or window yourself — the manual fallback for anything the browser agent cannot automate." />
      {!supported && <Notice>Your browser does not support screen capture (getDisplayMedia / MediaRecorder). Use a recent desktop Chrome, Edge or Firefox, or upload a recording in Assets.</Notice>}
      <ErrorBox error={err} />
      <div className="mt-3 grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card><CardHead title="Capture" sub="Pick “This tab” to record your running app." />
          <div className="p-4"><div className="relative aspect-video overflow-hidden rounded-md border border-line bg-black">
            {state === "stopped" && url ? <video src={url} controls className="h-full w-full" /> : <video ref={live} muted playsInline className="h-full w-full object-contain" />}
            {state === "idle" && <div className="absolute inset-0 grid place-items-center text-sm text-mute">Preview appears here</div>}
            {(state === "recording" || state === "paused") && <div className="absolute left-3 top-3 flex items-center gap-2 rounded bg-black/70 px-2 py-1 text-xs"><span className={`h-2 w-2 rounded-full ${state === "recording" ? "animate-pulse bg-red-500" : "bg-amber-400"}`} />{state === "paused" ? "PAUSED" : "REC"} {fmtTime(secs)}</div>}</div>
            {mic && <div className="mt-2 h-1.5 overflow-hidden rounded bg-panel2" aria-label="Microphone level"><div className="h-full bg-ok transition-all" style={{ width: `${level * 100}%` }} /></div>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {(state === "idle" || state === "stopped") && <Btn variant="primary" onClick={start} disabled={!supported}>● Start recording</Btn>}
              {(state === "recording" || state === "paused") && <><Btn onClick={pause}>{state === "paused" ? "Resume" : "Pause"}</Btn><Btn variant="danger" onClick={stop}>■ Stop</Btn><Btn onClick={shot} loading={busy === "shot"}>📷 Capture screenshot</Btn></>}
              {state === "stopped" && blob && <><Btn variant="ok" onClick={send} loading={busy === "up"}>Upload to project</Btn><Btn variant="ghost" onClick={() => { setBlob(null); setState("idle"); }}>Discard</Btn><span className="text-xs text-mute">{(blob.size / 1048576).toFixed(1)} MB</span></>}
            </div></div></Card>
        <Card><CardHead title="Options" />
          <div className="space-y-3 p-4"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mic} disabled={state === "recording" || state === "paused"} onChange={(e) => setMic(e.target.checked)} /> Capture microphone narration</label>
            <Field label="Assign to scene" hint="Organise footage by script scene."><Select value={sceneId} onChange={(e) => setSceneId(e.target.value)}><option value="">Unassigned</option>{scenes.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title}</option>)}</Select></Field>
            <p className="text-xs text-mute">Browser recordings are WebM; they are validated and converted to MP4 on upload so they can be trimmed and rendered.</p></div></Card>
      </div>
      <Card className="mt-4"><CardHead title="Footage library" />
        {!recs.length ? <div className="p-4"><Empty title="No recordings yet" hint="Record a walkthrough above, or run the browser agent in Website Walkthrough." /></div> :
          <div className="grid gap-3 p-4 sm:grid-cols-2 md:grid-cols-3">{recs.map((a) => <div key={a.id} className="overflow-hidden rounded-md border border-line">{a.kind === "recording" ? <video src={a.url} controls preload="metadata" className="aspect-video w-full bg-black" /> : <img src={a.url} alt={a.name} className="aspect-video w-full object-cover" />}
            <div className="space-y-1.5 p-2"><div className="flex items-center gap-1 text-xs"><span className="flex-1 truncate">{a.name}</span>{a.meta?.source === "walkthrough" && <Badge tone="accent">agent</Badge>}{a.durationSec && <span className="text-mute">{fmtTime(a.durationSec)}</span>}</div>
              <Select aria-label="Scene" className="!py-1 !text-xs" value={a.sceneId || ""} onChange={(e) => assign(a, e.target.value)}><option value="">Unassigned</option>{scenes.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title}</option>)}</Select></div></div>)}</div>}</Card>
    </div>
  );
}
export default function Page() { return <NeedProject><Inner /></NeedProject>; }
