// What a saved widget shows of itself in the list of saved things (app/library): its first card, its curve, the ideas of a map.
// Drawn from its data alone, so a list of many needs no frame and runs no script. It never gives an answer away: gaps stay
// gaps, and what they are to draw, find or place themselves isn't there. Server only: the graph's maths is a big file.
import type { WidgetKind, WidgetSpec } from "../board/types";
import type { ConceptsData } from "./kinds/concepts";
import { GAP as CARD_GAP, type FlashcardsData } from "./kinds/flashcards";
import { graphMath as M, type GraphData } from "./kinds/graph";
import { GAP, type QuizData } from "./kinds/quiz";
import type { StepsData } from "./kinds/steps";
import type { TimelineData } from "./kinds/timeline";
import type { LabData } from "./schemas";

/** A curve, or dots of one colour: `hue` counts the graph's own colours, 0 to 3. */
export interface Plot { look: "plot"; axes: string; fills: string[]; bars: string; lines: { d: string; hue: number; dash: boolean }[]; dots: { x: number; y: number; hue: number }[] }
export type Glance =
  | Plot
  | { look: "card"; text: string }
  | { look: "asked"; text: string; options: string[] }
  | { look: "events"; events: { when: string | null; name: string }[]; more: number }
  | { look: "chain"; ideas: string[]; says: string[] }
  | { look: "dials"; dials: { label: string; at: number }[] }
  | { look: "parts"; names: string[] }
  | { look: "words"; text: string };

/** The picture of a graph, in the shape of a slide. */
export const PLOT = { w: 320, h: 180, pad: 16 } as const;
/** Reads as a gap in a text and inside a formula alike. */
const HOLE = "\\_\\_\\_\\_";
type Range = [number, number];

/** In places of the picture, up is less. */
function scaleOf([x0, x1]: Range, [y0, y1]: Range) {
  const { w, h, pad } = PLOT, tall = y1 - y0;
  const X = (x: number) => Number((pad + ((x - x0) / (x1 - x0)) * (w - 2 * pad)).toFixed(1));
  // What runs off without end goes off the picture, and no further.
  const Y = (y: number) => Number((h - pad - ((Math.min(y1 + tall, Math.max(y0 - tall, y)) - y0) / tall) * (h - 2 * pad)).toFixed(1));
  return { X, Y, path: (run: number[][]) => `M${run.map(([x, y]) => `${X(x)} ${Y(y)}`).join("L")}` };
}
type Scale = ReturnType<typeof scaleOf>;
const boxOf = ({ X, Y }: Scale, x0: number, x1: number, y: number) => `M${X(x0)} ${Y(0)}V${Y(y)}H${X(x1)}V${Y(0)}Z`;
/** The two axes: where zero is, or at the edge when it isn't in view. */
const axesOf = ({ X, Y }: Scale, [x0, x1]: Range, [y0, y1]: Range) => {
  const at = ([lo, hi]: Range) => (lo > 0 ? lo : hi < 0 ? hi : 0);
  return `M${X(x0)} ${Y(at([y0, y1]))}H${X(x1)}M${X(at([x0, x1]))} ${Y(y0)}V${Y(y1)}`;
};

function plotOf(d: GraphData): Plot | null {
  /** What they draw themselves before they see it. */
  const asked = d.task?.do === "sketch" ? d.task.what : null;
  if (d.bars) {
    if (asked === "bars") return null;
    const x: Range = [0, d.bars.length], y = d.y?.range ?? M.fitRange(d.bars.map((b) => b.value), { base: true }), scale = scaleOf(x, y);
    return { look: "plot", axes: axesOf(scale, x, y), fills: [], bars: d.bars.map((b, i) => boxOf(scale, i + 0.16, i + 0.84, b.value)).join(""), lines: [], dots: [] };
  }
  const x = d.x?.range;
  if (!x) return null;
  const world = M.world(d), curves = (d.curves ?? []).map((c, i) => ({ ...world.curves[c.id], hue: (i + (d.histogram ? 1 : 0)) % 4, dash: !!c.dash })).filter((c) => c.id !== asked);
  const sets = (d.data ?? []).map((s, i) => ({ ...s, hue: ((d.curves?.length ?? 0) + i) % 4, id: `data${i + 1}` })).filter((s) => s.id !== asked);
  const points = (d.points ?? []).map((p) => ({ x: world.value(p.x), y: p.on ? world.curves[p.on].f(world.value(p.x)) : world.value(p.y ?? 0) })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const values = d.histogram?.values ?? [];
  const bins = d.histogram ? M.binned(values, d.histogram.width).map((b) => ({ ...b, y: d.histogram!.density ? b.count / (values.length * (b.to - b.from)) : b.count })) : [];
  if (!curves.length && !sets.length && !points.length && !bins.length && !world.regions.length) return null;

  const whole = curves.some((c) => c.kind === "relation"), flat = (PLOT.h - 2 * PLOT.pad) / (PLOT.w - 2 * PLOT.pad);
  const runsOf = (f: (x: number) => number, tall: number) => M.sample(f, x[0], x[1], 240, tall).runs;
  const heights = [...curves.flatMap((c) => (c.kind === "fn" ? runsOf(c.f, x[1] - x[0]).flat().map((p) => p[1]) : [])), ...sets.flatMap((s) => s.points.map((p) => p[1])), ...points.map((p) => p.y), ...bins.map((b) => b.y)];
  // A circle is round: both axes have one scale then.
  const half = ((x[1] - x[0]) * flat) / 2;
  let y: Range = d.y?.range ?? (whole ? [-half, half] : M.fitRange(heights, { base: bins.length > 0 })), wide: Range = x;
  if (whole) {
    const [tall, middle] = [y[1] - y[0], (x[0] + x[1]) / 2];
    if (tall / (x[1] - x[0]) > flat) wide = [middle - tall / flat / 2, middle + tall / flat / 2];
    else y = [(y[0] + y[1]) / 2 - half, (y[0] + y[1]) / 2 + half];
  }
  const scale = scaleOf(wide, y), view = { x0: wide[0], x1: wide[1], y0: y[0], y1: y[1] };
  return {
    look: "plot", axes: axesOf(scale, wide, y),
    fills: world.regions.map((r) => M.contour(r.F, view, 48, 27).fill.map((shape) => `${scale.path(shape)}Z`).join("")),
    bars: bins.map((b) => boxOf(scale, b.from, b.to, b.y)).join(""),
    lines: [
      ...curves.map((c) => ({ d: (c.kind === "fn" ? runsOf(c.f, y[1] - y[0]) : M.contour(c.f, view, 64, 36).lines).filter((r) => r.length > 1).map(scale.path).join(""), hue: c.hue, dash: c.dash })),
      ...sets.filter((s) => s.line).map((s) => ({ d: scale.path(s.points), hue: s.hue, dash: false })),
    ],
    dots: [...sets.filter((s) => !s.line).flatMap((s) => s.points.map(([px, py]) => ({ x: scale.X(px), y: scale.Y(py), hue: s.hue }))), ...points.map((p) => ({ x: scale.X(p.x), y: scale.Y(p.y), hue: 0 }))],
  };
}

/** The year of a date. A bare number of some unit says nothing without the rest of its line. */
const yearOf = (at: unknown) => (typeof at === "string" && /^\d{3,4}(?=-|$)/.exec(at)?.[0]) || null;
const EVENTS = 4, IDEAS = 3, DIALS = 3, PARTS = 5;

/** null: nothing of it can be shown without giving something away, or it has nothing to show. */
const OF: Record<WidgetKind, (data: never) => Glance | null> = {
  flashcards: ({ cards: [first] }: FlashcardsData) => ({ look: "card", text: first.front.replace(CARD_GAP, (all, gap) => (gap ? HOLE : all)) }),
  quiz: ({ questions: [q] }: QuizData) =>
    "text" in q ? { look: "asked", text: q.text.replace(GAP, HOLE), options: [] } : { look: "asked", text: q.question, options: "options" in q ? q.options.slice(0, 3).map((o) => o.text) : [] },
  steps: (d: StepsData) => ({ look: "asked", text: d.problem, options: [] }),
  graph: (d: GraphData) => plotOf(d) ?? (d.task?.ask ? { look: "words", text: d.task.ask } : null),
  timeline: (d: TimelineData) => {
    const there = d.events.filter((e) => !e.place);
    return there.length ? { look: "events", events: there.slice(0, EVENTS).map((e) => ({ when: e.when ?? yearOf(e.at), name: e.name })), more: there.length - Math.min(there.length, EVENTS) } : null;
  },
  concepts: (d: ConceptsData) => {
    // From idea to idea along links that have nothing left open.
    const open = new Set(d.ideas.filter((x) => x.not.length).map((x) => x.id));
    const links = d.links.filter((l) => l.find === null && !l.not.length && !open.has(l.from) && !open.has(l.to));
    if (!links.length) return null;
    const way = [links[0].from], says: string[] = [];
    for (let link: (typeof links)[number] | undefined = links[0]; link && way.length < IDEAS; link = links.find((l) => l.from === way.at(-1) && !way.includes(l.to))) { way.push(link.to); says.push(link.says); }
    return { look: "chain", ideas: way.map((id) => d.ideas.find((x) => x.id === id)!.name), says };
  },
  lab: (d: LabData & { explore?: { parts?: { name: string; label?: string | null }[] } | null }) => {
    const dials = d.controls.flatMap((c) => (c.type === "slider" && !("kit" in c && c.kit) ? [{ label: c.label, at: (c.value - c.min) / (c.max - c.min) }] : [])).slice(0, DIALS);
    if (dials.length) return { look: "dials", dials };
    const names = d.explore?.parts?.map((p) => p.label ?? p.name).slice(0, PARTS) ?? [];
    return names.length ? { look: "parts", names } : d.predict ? { look: "words", text: d.predict.ask } : null;
  },
  // Shown by the picture itself, once there is one.
  image: () => null,
};

/** Its title, set large, stands for whatever can't be shown, also for a widget from before its kind took the shape it has now. */
export function glanceOf(widget: WidgetSpec): Glance {
  let seen: Glance | null = null;
  try { seen = OF[widget.kind](widget.data as never); } catch { /* the title it is */ }
  return seen ?? { look: "words", text: widget.title };
}
