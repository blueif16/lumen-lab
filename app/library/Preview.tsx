"use client";
// What a saved thing shows of itself in the library's list: what he wrote or drew as on the board, smaller, and of a widget a
// piece of what is in it (lib/widgets/glance.ts), in the colours it has there. Nothing here can be pressed.
import "@/components/board/board.css";
import "./library.css";
import { Drawing } from "@/components/board/Drawing";
import { fits } from "@/components/board/fits";
import { Written } from "@/components/board/Written";
import { Markdown } from "@/components/deck/Markdown";
import { layoutSketch } from "@/lib/board/sketch";
import type { Glance } from "@/lib/widgets/glance";
import { sketchOf, type SavedThing } from "@/lib/widgets/saved";
import { WORDS } from "./words";

type Shown = Exclude<SavedThing, { type: "widget" }>;

export function Preview({ thing }: { thing: Shown }) {
  if (thing.type === "sketch") {
    const sketch = sketchOf(thing), { box, fit } = layoutSketch(sketch);
    // The whole of it, as big as it fits: a drawing takes its height from its width.
    return (
      <span className="l-in grid h-full place-items-center">
        <span className="block h-full w-full [container-type:size]"><span className="mx-auto block" style={{ width: `min(100cqw, ${((fit / box.h) * 100).toFixed(2)}cqh)` }}><Drawing sketch={sketch} /></span></span>
      </span>
    );
  }
  return (
    <span className="l-in l-write" data-kind={thing.kind}>
      <span ref={fits} className="block w-full">
        <Written item={{ type: "write", id: "preview", kind: thing.kind, text: thing.text, place: { where: "next", of: null, col: null, row: null, w: 12, h: null } }} />
      </span>
    </span>
  );
}

/** The graph's own colours (public/widget-frame/graph.js). */
const HUES = ["#2676c4", "#d9730d", "#a3195b", "#0f9f98"];

export function WidgetGlance({ glance: g }: { glance: Glance }) {
  switch (g.look) {
    case "plot":
      return (
        <svg viewBox="0 0 320 180" className="absolute inset-0 h-full w-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
          {g.fills.map((d, i) => <path key={i} d={d} fill={HUES[i % 4]} fillOpacity={0.16} />)}
          {g.bars && <path d={g.bars} fill={HUES[0]} fillOpacity={0.55} />}
          <path d={g.axes} stroke="var(--color-navy)" strokeWidth={1.2} />
          {g.lines.map((l, i) => <path key={i} d={l.d} stroke={HUES[l.hue]} strokeWidth={2.6} strokeDasharray={l.dash ? "6 6" : undefined} />)}
          {g.dots.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={3.4} fill={HUES[p.hue]} stroke="var(--color-paper-raised)" strokeWidth={1.2} />)}
        </svg>
      );
    case "card": return <span className="l-in l-card"><span><Markdown text={g.text} /></span></span>;
    case "asked":
      return (
        <span className="l-in l-asked">
          <span className="l-say"><Markdown text={g.text} /></span>
          {g.options.map((o, i) => <span key={i} className="l-option"><Markdown text={o} /></span>)}
        </span>
      );
    case "events":
      return (
        <span className="l-in l-events">
          {g.events.map((e, i) => <span key={i}>{e.when && <b>{e.when}</b>} <span>{e.name}</span></span>)}
          {g.more > 0 && <i>{WORDS.moreEvents(g.more)}</i>}
        </span>
      );
    case "chain":
      return (
        <span className="l-in l-chain">
          {g.ideas.flatMap((name, i) => [i > 0 && <i key={`${i} says`}>{g.says[i - 1]}</i>, <span key={i}>{name}</span>])}
        </span>
      );
    case "dials":
      return (
        <span className="l-in l-dials">
          {g.dials.map((d, i) => <span key={i}><span>{d.label}</span><i style={{ "--at": `${(d.at * 100).toFixed(1)}%` } as React.CSSProperties} /></span>)}
        </span>
      );
    case "parts": return <span className="l-in l-parts">{g.names.map((n, i) => <span key={i}>{n}</span>)}</span>;
    case "words": return <span className="l-in l-words"><Markdown text={g.text} /></span>;
  }
}
