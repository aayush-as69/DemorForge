// Builds editable video-draft timelines from an approved script, voiceovers and captured/uploaded visuals.
import { getTemplate } from "./templates.js";
import { generateSubtitles } from "./subtitle_service.js";
import { sid } from "./script_generator.js";

export const totalDuration = (tl) => (tl.scenes || []).reduce((n, s) => n + (Number(s.duration) || 0), 0);

export function buildTimeline({ script, project, voiceByScene = {}, visualByScene = {}, assetsById = {}, templateId = "modern-saas", aspect = "16:9", width = 1920, height = 1080 }) {
  const tpl = getTemplate(templateId);
  const scenes = script.scenes.map((sc) => {
    const va = visualByScene[sc.id]; const vo = voiceByScene[sc.id];
    const asset = va ? assetsById[va] : null;
    const isVideo = asset?.mime?.startsWith("video");
    const voiceDur = vo?.durationSec || null;
    return {
      id: sc.id, title: sc.title, role: sc.role, narration: sc.narration, onScreenText: sc.onScreenText || "",
      duration: Math.round(Math.max(sc.duration || 3, voiceDur ? voiceDur + 0.5 : 0) * 10) / 10, transition: sc.transition || tpl.transition,
      visual: { assetId: va || null, type: asset ? (isVideo ? "video" : "image") : "card", trimStart: 0, fit: "contain" },
      voice: vo?.assetId ? { assetId: vo.assetId, duration: voiceDur, offset: 0, isMock: !!vo.isMock } : null,
      camera: { type: "none", strength: 1, focus: null }, highlights: [], textOverlays: [],
    };
  });
  const tl = {
    version: 1, templateId, aspect, width, height, fps: 30, projectName: project.name,
    intro: { enabled: true, title: project.name, subtitle: project.description?.slice(0, 90) || "", seconds: tpl.intro.seconds },
    outro: { enabled: true, title: tpl.outro.text, subtitle: project.repoUrl || project.siteUrl || "", seconds: tpl.outro.seconds },
    branding: { name: project.name, logoAssetId: project.branding?.logoAssetId || null, url: project.repoUrl || project.siteUrl || "" },
    scenes,
    audio: { voiceVolume: 1, voiceMuted: false, videoMuted: false, music: { assetId: null, volume: 0.18, muted: false } },
    subtitles: { enabled: true, font: tpl.caption.font, size: tpl.caption.size, position: tpl.caption.position, box: tpl.caption.box, color: tpl.caption.color, highlightColor: tpl.caption.highlight, highlightWords: [], captions: [], maxChars: 42 },
  };
  tl.subtitles.captions = generateSubtitles(tl);
  return tl;
}

export function splitScene(timeline, sceneId, at) {
  const i = timeline.scenes.findIndex((s) => s.id === sceneId);
  if (i < 0) throw new Error("Scene not found");
  const s = timeline.scenes[i];
  if (!(at > 0.5 && at < s.duration - 0.5)) throw new Error("Split point must be at least 0.5s from either end");
  const words = s.narration.split(/\s+/).filter(Boolean);
  const k = Math.round((words.length * at) / s.duration);
  const a = { ...s, duration: Math.round(at * 100) / 100, narration: words.slice(0, k).join(" "), transition: "cut", textOverlays: [], highlights: (s.highlights || []).filter((h) => (h.start ?? 0) < at) };
  const b = { ...JSON.parse(JSON.stringify(s)), id: sid(), title: `${s.title} (2)`, duration: Math.round((s.duration - at) * 100) / 100, narration: words.slice(k).join(" "), onScreenText: "", highlights: [], textOverlays: [] };
  b.visual.trimStart = Math.round(((s.visual?.trimStart || 0) + at) * 100) / 100;
  if (s.voice) b.voice = { ...s.voice, offset: Math.round(((s.voice.offset || 0) + at) * 100) / 100 };
  timeline.scenes.splice(i, 1, a, b);
  timeline.subtitles.captions = (timeline.subtitles.captions || []).filter((c) => c.sceneId !== s.id);
  timeline.subtitles.captions.push(...generateSubtitles({ scenes: [a, b] }, { maxChars: timeline.subtitles.maxChars || 42 }));
  return timeline;
}
