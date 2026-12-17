// What tests/frame/targets.e2e.test.ts loads into the harness page: the real SlideFrame, with everything it can say written down.
import { createRef } from "react";
import { createRoot } from "react-dom/client";
import { SlideFrame, type FrameHandle } from "@/components/frame/SlideFrame";
import { DEFAULT_TOKENS, type FrameSelection, type FrameTap, type FrameTarget, type Play, type SlideFrameProps } from "@/lib/types";

const place = document.createElement("div");
place.style.cssText = "position:fixed;inset:0;background:white";
document.body.append(place);
const root = createRoot(place);
const handle = createRef<FrameHandle>();

const bench = {
  reports: 0,
  taps: [] as FrameTap[],
  selections: [] as (FrameSelection | null)[],
  moved: [] as FrameTarget[][],
  prints: [] as string[],
  plays: [] as Play[],
  keys: [] as [string, boolean][],
  touches: 0,

  show(props: Partial<SlideFrameProps> & { html: string }, withTap = true) {
    Object.assign(bench, { reports: 0, taps: [], selections: [], moved: [], prints: [], plays: [], keys: [], touches: 0 });
    root.render(
      <SlideFrame
        key={Math.random()} ref={handle} source="generated" tokens={DEFAULT_TOKENS} title="Test slide" {...props}
        onReport={() => bench.reports++} onSelect={(s) => bench.selections.push(s)} onTap={withTap ? (t) => bench.taps.push(t) : undefined}
        onTargets={(t) => bench.moved.push(t)} onPrint={(p) => bench.prints.push(p)} onPlay={(p) => bench.plays.push(p)} onKey={(key, repeat) => bench.keys.push([key, repeat])} onTouch={() => bench.touches++}
      />,
    );
  },
  targets: () => handle.current!.targets(),
};
export type Bench = typeof bench;
Object.assign(window, { bench });
