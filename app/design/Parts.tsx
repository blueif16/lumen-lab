"use client";
import { useRef, useState, type ReactNode } from "react";
import { Banner } from "@/components/deck/Banner";
import { Companion } from "@/components/deck/Companion";
import { CompanionFace } from "@/components/deck/CompanionFace";
import "@/components/deck/deck.css";
import { Markers } from "@/components/deck/Markers";
import { NodeState } from "@/components/deck/NodeState";
import { OutputIcon } from "@/components/deck/OutputIcon";
import { SlideCards, StatusLine } from "@/components/deck/PlanStatus";
import { Progress } from "@/components/deck/Progress";
import { Button } from "@/components/deck/ui";
import { AskBox } from "@/components/guide/AskBox";
import { Mascot, MascotStyle } from "@/components/guide/Mascot";
import { MascotPicker } from "@/components/guide/MascotPicker";
import { BoardButton } from "@/components/course/ui";
import { BranchEndBar } from "@/components/tree/BranchEndBar";
import type { Exchange, NewsLine, SlideCard } from "@/lib/client/session-store";
import { SILENT } from "@/lib/client/talk";
import { copy } from "@/lib/copy";
import { DEFAULT_LOOK, FACES, type Answer, type BBox, type Preset, type TreeNode } from "@/lib/types";

/* ---------- sample data ---------- */
const TITLES = [
  "A VLA is a vision-language model that also writes motor commands", "Robot control became next-token prediction", "Three shifts in four years",
  "π0.5 thinks in words, then moves in flows", "π0.5 learns in tokens, then acts in flows", "In 2026 the question moved", "A VLA buys generalization",
];
const node = (id: string, label: string, title: string, patch: Partial<TreeNode> = {}): TreeNode => ({
  id, sessionId: "s", parentId: null, kind: "trunk", slideId: null, label, order: Number(label) || 1, title, status: "ready", html: "", summary: "",
  eventId: null, template: null, repairs: 0, fallback: false, error: null, answers: [], ...patch,
});
const grown = (id: string, parentId: string, label: string, title: string, status: TreeNode["status"] = "ready") => node(id, label, title, { parentId, kind: "branch", order: 1, status });
const NODES = [...TITLES.map((t, i) => node(`n${i + 1}`, String(i + 1), t)), grown("b1", "n2", "2.a", "What a tokenizer does to a movement"), grown("b2", "n4", "4.a", "What the KV arrow carries")];

const slide = (status: SlideCard["status"], label: string, title: string): SlideCard => ({ key: label, label, title, nodeId: label, status });
function asked(key: string, bbox: BBox, preset: Preset, got: { answer?: Answer["status"]; cards?: SlideCard[]; phase?: "working" | "done" | "failed" }): Exchange {
  const ask = { nodeId: "n4", selection: { kind: "region" as const, bbox, text: "" }, preset, question: null, source: "popover" as const };
  return {
    key, nodeId: "n4", at: 0, ask, promoted: null, cards: got.cards ?? [],
    run: { key, event: ask, eventId: key, at: 0, phase: got.phase ?? "done", statusLine: "Drawing the KV arrow", plan: null, nodeIds: [], error: got.phase === "failed" ? "failed" : null },
    answer: got.answer ? { id: key, nodeId: "n4", eventId: key, source: "popover", preset, question: null, selection: ask.selection, text: "", status: got.answer, createdAt: 0, promotedNodeId: null } : null,
  };
}
const row = (i: number): BBox => [0.22, 0.12 + i * 0.17, 0.78, 0.2 + i * 0.17];
const ASKED: [string, Exchange][] = [
  ["Working on it", asked("1", row(0), "visual", { phase: "working", cards: [slide("pending", "4.a", "")] })],
  ["Written answer", asked("2", row(1), "simpler", { answer: "ready" })],
  ["Two new slides", asked("3", row(2), "visual", { cards: [slide("ready", "4.a", ""), slide("ready", "4.b", "")] })],
  ["Both", asked("4", row(3), "example", { answer: "ready", cards: [slide("ready", "4.c", "")] })],
  ["Didn't work", asked("5", row(4), "quiz", { phase: "failed" })],
];
const NEWS: NewsLine[] = [{ kind: "slides", slides: ["b2"], items: [{ id: "x", key: "3", kind: "slides", slides: ["b2"], by: "companion", state: "new", after: null } as unknown as NewsLine["items"][number]] }];
const COLOURS = [["bg-you", "You: asking, what you pointed at, where you are"], ["bg-answer", "A written answer"], ["bg-slide", "A new slide, and going on"], ["bg-failed", "Didn't work"], ["bg-companion", "The companion"]];
const FACES_SHOWN = [...FACES, "thinking"] as const;
const none = () => {};
const quiet = { getState: () => SILENT, subscribe: () => none, down: none, up: none, press: none, stop: none };

/* ---------- the page ---------- */
const Part = ({ title, children }: { title: string; children: ReactNode }) => <section><h2 className="mb-3 text-lg font-semibold">{title}</h2>{children}</section>;

export function Parts() {
  const [at, setAt] = useState("n4");
  const [look, setLook] = useState(DEFAULT_LOOK);
  const home = useRef<HTMLElement>(null);
  return (
    <main className="mx-auto grid max-w-5xl gap-x-12 gap-y-12 px-6 py-12 md:grid-cols-2">
      <Part title="Colours">
        <ul className="space-y-2">{COLOURS.map(([bg, use]) => <li key={bg} className="flex items-center gap-3 text-[15px]"><span className={`h-8 w-12 shrink-0 rounded ${bg}`} />{use}</li>)}</ul>
      </Part>
      <Part title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <BoardButton>{copy.home.resume}</BoardButton><BoardButton look="line">{copy.home.start}</BoardButton>
          <Button look="ask">{copy.ask.submit}</Button><Button>{copy.ask.retry}</Button>
          <Button look="slide" icon={<OutputIcon kind="slide" className="ml-1.5 text-slide-ink" />}>{copy.answer.makeSlide}</Button>
        </div>
        <div className="mt-4"><BranchEndBar nodes={NODES} currentId="b2" onJump={setAt} /></div>
      </Part>
      <Part title="Asking">
        <div className="w-[436px] rounded-card bg-card shadow-card"><AskBox selection={{ kind: "slide", bbox: null, text: "" }} draft="" voice={quiet} onDraft={none} onAsk={none} home={home} /></div>
      </Part>
      <Part title="Markers on a slide">
        <div className="relative h-[250px] w-[444px] max-w-full rounded-md bg-card">
          <Markers list={ASKED.map(([, x]) => x)} stage={{ w: 444, h: 250 }} margin={300} openKey={null} onPick={none} />
          {ASKED.map(([name], i) => <p key={name} className="absolute text-[15px]" style={{ left: "22%", top: `${12 + i * 17}%` }}>{name}</p>)}
        </div>
      </Part>
      <Part title="What's being made">
        <div className="rounded-card bg-card p-4 shadow-card">
          <StatusLine x={ASKED[0][1]} />
          <SlideCards className="mt-2" onOpen={none} x={{ ...ASKED[2][1], cards: [slide("pending", "4.a", "What the KV arrow carries"), slide("ready", "4.b", "Ten flow steps, one at a time"), slide("failed", "4.c", "Why the prefix is read once")] }} />
        </div>
      </Part>
      <Part title="Companion">
        <MascotPicker value={look} onChange={setLook} />
        <MascotStyle look={look}>
          <ul className="mt-6 flex flex-wrap gap-5">{FACES_SHOWN.map((f) => <li key={f} className="grid justify-items-center gap-2 text-[13px] capitalize"><Mascot face={f} size={56} />{f}</li>)}</ul>
          <div className="mt-6 flex flex-wrap items-center gap-8"><Mascot key={look.shape} face="attentive" speaking size={44} /><Mascot face="curious" side="left" size={44} /><span className="rounded-md bg-ink p-4"><Mascot face="pleased" size={44} /></span><span className="h-8 w-24 rounded-md border-[3px] border-companion" /></div>
        </MascotStyle>
      </Part>
      <Part title="Companion in the corner (until the cursor is in)">
        <div className="flex items-center gap-6">{(["idle", "working", "speaking"] as const).map((m) => <CompanionFace key={m} mood={m} size={44} />)}</div>
        <div className="mt-24 flex justify-end pr-2">
          <Companion lines={NEWS} working={false} unread chatOpen={false} talk={[]} nodes={NODES} onChat={none} onAct={none} onNotNow={none} onQuiet={none} />
        </div>
      </Part>
      <div className="md:col-span-2">
        <Part title="Progress"><div className="overflow-hidden rounded-card border border-line"><Progress nodes={NODES} currentId={at} onJump={setAt} /></div></Part>
      </div>
      <Part title="A slide on its way"><div className="relative h-[250px] w-[444px] max-w-full"><NodeState stage={{ w: 444, h: 250 }} node={grown("p", "n4", "4.b", "Ten flow steps, one at a time", "pending")} onRetry={none} /></div></Part>
      <Part title="A slide that failed"><div className="relative h-[250px] w-[444px] max-w-full"><NodeState stage={{ w: 444, h: 250 }} node={grown("f", "n4", "4.c", "Why the prefix is read once", "failed")} onRetry={none} /><Banner busy={false} onRefresh={none} onClose={none} /></div></Part>
    </main>
  );
}
