"use client";
import { useState } from "react";
import { Film, ImageIcon, Music } from "lucide-react";
import { cx } from "@/components/ui";

const TABS = [["all", "All"], ["video", "Video"], ["image", "Images"], ["audio", "Audio"]];
const kindOf = (a) => (a.mime.startsWith("video") ? "video" : a.mime.startsWith("image") ? "image" : a.mime.startsWith("audio") ? "audio" : "other");

/** Project media. Click video/images to put them on the selected scene; audio has an inline player. */
export function MediaLibrary({ assets, selectedSceneTitle, usedIds, onUse }) {
  const [tab, setTab] = useState("all");
  const rank = { video: 0, image: 1, audio: 2 };
  const list = assets.filter((a) => ["video", "image", "audio"].includes(kindOf(a)) && a.kind !== "export" && (tab === "all" || kindOf(a) === tab)).sort((x, y) => rank[kindOf(x)] - rank[kindOf(y)]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-3 pt-3 text-xs font-semibold">Media</div>
      <div role="tablist" aria-label="Media type" className="flex gap-1 px-3 py-2">
        {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cx("rounded-md px-2 py-1 text-[11px] transition", tab === k ? "bg-violet-soft text-accent" : "text-mute hover:text-white")}>{label}</button>)}
      </div>
      <p className="px-3 pb-2 text-[11px] text-dim">{selectedSceneTitle ? <>Click to use on <b className="text-mute">{selectedSceneTitle}</b></> : "Select a scene to place media."}</p>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
        {list.length === 0 && <p className="rounded-lg border border-dashed border-line2 p-3 text-xs text-mute">{assets.length ? "Nothing of this type in the project." : "No media yet. Upload files in Assets, or capture them in Website Walkthrough or Recordings."}</p>}
        {list.map((a) => {
          const k = kindOf(a); const Icon = k === "video" ? Film : k === "image" ? ImageIcon : Music; const used = usedIds.has(a.id);
          return (
            <div key={a.id} className="rounded-lg border border-line bg-panel2 p-1.5">
              <button type="button" disabled={k === "audio" || !selectedSceneTitle} onClick={() => onUse(a)} title={k === "audio" ? a.name : `Use “${a.name}” on the selected scene`} className="flex w-full items-center gap-2 text-left disabled:cursor-default">
                <span className="grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded bg-[#111214] text-mute">
                  {k === "image" ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={a.url} alt="" className="h-full w-full object-cover" /> : <Icon size={15} />}
                </span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-medium">{a.name}</span><span className="text-[10px] text-dim">{a.kind}{used ? " · in use" : ""}</span></span>
              </button>
              {k === "audio" && <audio src={a.url} controls preload="none" className="mt-1.5 h-7 w-full" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
