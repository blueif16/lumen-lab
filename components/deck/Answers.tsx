"use client";
// Everything asked on this slide so far. Opens from the tray; picking one puts its card back beside the selection.
import { useRef } from "react";
import { copy } from "@/lib/copy";
import { outputKinds, type Exchange } from "@/lib/client/session-store";
import "@/components/decor/decor.css";
import { OutputIcon, TONE } from "./OutputIcon";
import { usePanelFocus } from "./panel";
import { aboutWhat, Question } from "./ui";

export function Answers({ list, onPick }: { list: Exchange[]; onPick: (key: string) => void }) {
  const panel = useRef<HTMLDivElement>(null);
  usePanelFocus(panel);
  return (
    <div ref={panel} tabIndex={-1} role="region" aria-label={copy.tree.answers(list.length)}
      className="quiet-focus tile card-in absolute bottom-3 right-3 z-20 max-h-[calc(100%-24px)] w-[min(340px,calc(100%-24px))] overflow-y-auto p-1.5 text-ink">
      {/* Split by his dashed path, like the chat. */}
      <ul className="divide-y-[1.5px] divide-dashed divide-ink/15">
        {list.map((x) => {
          const about = aboutWhat(x.ask.selection);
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
