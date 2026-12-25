// Mounts the real components on a bare page. Only the tests load this: it isn't a route of the app.
import { createRef, StrictMode, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BranchEndBar } from "@/components/tree/BranchEndBar";
import { Breadcrumbs } from "@/components/tree/Breadcrumbs";
import { TreeDrawer } from "@/components/tree/TreeDrawer";
import { SlideFrame, type FrameHandle } from "@/components/frame/SlideFrame";
import { DEFAULT_TOKENS, type BBox, type FrameReport, type FrameSelection, type SlideFrameProps, type TreeNode } from "@/lib/types";
import "@/app/globals.css";

const reactRoot = createRoot(document.getElementById("app")!);
// Strict, because Next runs the app that way in development: every effect runs twice.
const root = { render: (ui: ReactNode) => reactRoot.render(<StrictMode>{ui}</StrictMode>) };
const handle = createRef<FrameHandle>();
let drawFrame: (changes: Partial<SlideFrameProps>) => void;

const harness = {
  selections: [] as (FrameSelection | null)[],
  reports: [] as FrameReport[],
  keys: [] as string[],
  jumps: [] as string[],
  /** What a game says about each move, as it arrives from the frame. */
  plays: [] as Record<string, unknown>[],
  /** Each time they've touched something in the slide that can be pressed. */
  touches: [] as true[],

  frame(props: Partial<SlideFrameProps> & { html: string }, box = "width:100vw;height:100vh") {
    harness.selections = [];
    harness.reports = [];
    harness.keys = [];
    harness.plays = [];
    harness.touches = [];
    let now: ComponentProps<typeof SlideFrame> = {
      source: "generated",
      tokens: DEFAULT_TOKENS,
      title: "Test slide",
      onSelect: (s) => harness.selections.push(s),
      onReport: (r) => harness.reports.push(r),
      onKey: (k) => harness.keys.push(k),
      onTouch: () => harness.touches.push(true),
      ...props,
    };
    const style = Object.fromEntries(box.split(";").filter(Boolean).map((r) => r.split(":").map((s) => s.trim())));
    const key = Math.random();
    drawFrame = (changes) => {
      now = { ...now, ...changes };
      root.render(<div key={key} style={style}><SlideFrame {...now} ref={handle} /></div>);
    };
    drawFrame({});
  },
  snapshot: (bbox: BBox) => handle.current!.snapshot(bbox),
  /** New props for the frame that is already there. */
  update: (changes: Partial<SlideFrameProps>) => drawFrame(changes),
  /** Two frames side by side, for messages that claim to come from the other one. */
  pair(a: string, b: string) {
    const reports: Record<string, FrameReport[]> = { a: [], b: [] };
    const selections: Record<string, unknown[]> = { a: [], b: [] };
    root.render(
      <div style={{ display: "flex" }}>
        {Object.entries({ a, b }).map(([id, html]) => (
          <div key={id} style={{ width: 600, height: 400 }}>
            <SlideFrame html={html} source="generated" tokens={DEFAULT_TOKENS} title={id} onReport={(r) => reports[id].push(r)} onSelect={(s) => selections[id].push(s)} />
          </div>
        ))}
      </div>,
    );
    return Object.assign(harness, { pairReports: reports, pairSelections: selections });
  },
  tree(nodes: TreeNode[], currentId: string, open = true) {
    const jump = (id: string) => {
      harness.jumps.push(id);
      harness.tree(nodes, id, open);
    };
    root.render(
      <div className="flex h-screen flex-col">
        <div className="p-4"><Breadcrumbs nodes={nodes} currentId={currentId} onJump={jump} /></div>
        <div className="mt-auto flex justify-center p-6"><BranchEndBar nodes={nodes} currentId={currentId} onJump={jump} /></div>
        <TreeDrawer nodes={nodes} currentId={currentId} open={open} onClose={() => harness.tree(nodes, currentId, false)} onJump={jump} />
      </div>,
    );
  },
  clear: () => root.render(null),
};
export type Harness = typeof harness;
window.addEventListener("message", ({ data }) => {
  if (data?.type !== "play") return;
  const { type, token, ...play } = data;
  harness.plays.push(type && token ? play : { forged: true });
});
Object.assign(window, { harness });
