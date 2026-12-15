"use client";
// Everything asked on this slide so far. Opens from the tray; picking one puts its card back beside the selection.
import { copy } from "@/lib/copy";
import { outputKinds, type Exchange } from "@/lib/client/session-store";
import { OutputIcon, TONE } from "./OutputIcon";
import { Question } from "./ui";

export function Answers({ list, onPick }: { list: Exchange[]; onPick: (key: string) => void }) {
  return (
    <div role="region" aria-label={copy.tree.answers(list.length)}
      className="card-in absolute bottom-3 right-3 z-20 max-h-[calc(100%-24px)] w-[min(340px,calc(100%-24px))] overflow-y-auto rounded-card bg-card p-1.5 text-ink shadow-card">
      <ul>
        {list.map((x) => {
          const about = x.ask.selection.kind === "slide" ? "" : x.ask.selection.text.trim();
          return (
            <li key={x.key}>
              <button type="button" onClick={() => onPick(x.key)} className="block w-full cursor-pointer rounded-md px-3 py-2.5 text-left hover:bg-soft">
                <span className="flex items-start gap-3">
                  <Question ask={x.ask} className="line-clamp-3 flex-1" />
                  <span className="flex gap-2 pt-1">{outputKinds(x).map((k) => <OutputIcon key={k} kind={k} className={TONE[k].text} />)}</span>
                </span>
                {about && <span className="mt-0.5 line-clamp-1 text-[13.5px] text-ink-dim">{about}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
