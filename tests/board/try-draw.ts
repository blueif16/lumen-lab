// Does he draw well? Opens a board on each of a few topics from different subjects and plays two turns with the real model,
// through the same code as the app: his instructions, the checks, the log. Prints every line, stroke and complaint, and saves the items
// for tests/board/look-draw.ts, which takes a picture of each board. Calls Fireworks, so it is a script, never a test.
//   LEARNEASE_DATA_DIR=<a folder of its own> pnpm tsx --env-file=.env.local tests/board/try-draw.ts <out.json> [from topic] [to topic]
import "../../scripts/own-db";
import { writeFileSync } from "node:fs";
import { strokeText } from "@/lib/board/log";
import { TYPE_PX } from "@/lib/board/pace";
import { resolvePlace, rowsFor, type Placed } from "@/lib/board/place";
import { sketchHeight, wordsSize } from "@/lib/board/sketch";
import { COLUMN_PX, type BoardEvent, type BoardStreamEvent, type StreamItem } from "@/lib/board/types";
import { biology } from "../orchestrator/courses";

const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("@/lib/slide-kit/templates");
const lib = await import("@/lib/sessions");
const store = await import("@/lib/board/store");
const { startTurn } = await import("@/lib/agents/board");

/** What the board is opened for, and what the student says after the first turn. Nothing here asks for a drawing. */
const TOPICS: [string, string][] = [
  ["Why does a ladder leaning against a smooth wall slide away?", "Where exactly does the friction come in?"],
  ["What does the derivative at a point mean?", "And why does the secant turn into the tangent?"],
  ["How does a signal get from one nerve cell to the next at a synapse?", "What stops the signal again?"],
  ["What happens in a market when the state sets a maximum price for rent?", "Who loses out?"],
  ["What does a catalyst change about a reaction?", "Is the energy that comes out still the same?"],
  ["How do you put a new node into the middle of a linked list?", "What goes wrong if I do the two steps the other way round?"],
  ["How does a convex lens make an image that is upside down?", "What if I hold the thing closer than the focal point?"],
  ["Wie funktioniert ein Flaschenzug?", "Und warum muss ich dann mehr Seil ziehen?"],
  ["月亮为什么有圆缺？", "那为什么不是每个月都有月食？"],
  ["How did a medieval castle keep attackers out?", "And how did they get in anyway?"],
];

const [out = "boards.json", from = "1", to = String(TOPICS.length)] = process.argv.slice(2);

async function one([topic, then]: [string, string], n: number) {
  const session = await lib.createSession("bio");
  const board = await store.createBoard({ sessionId: session.id, nodeId: null, title: topic.slice(0, 80) });
  const items: StreamItem[] = [], lines: string[] = [], rejected: string[] = [];
  let events: BoardEvent[] = [];
  const first: number[] = [];
  for (const [i, text] of [topic, then].entries()) {
    const t0 = performance.now();
    let said = false;
    const had = items.length;
    const { finished } = await startTurn(board.id, { input: { source: i ? "typed" : "open", text }, events }, (e: BoardStreamEvent) => {
      if (e.type === "item") { items.push(e.item); if (e.item.type === "say" && !said) { said = true; first.push(Math.round(performance.now() - t0)); } }
      if (e.type === "item.rejected") rejected.push(e.reason);
    });
    await finished;
    // The page, roughly: where everything lands.
    const things = await store.thingsOn(board.id), placed: Placed[] = [];
    events = things.map((t): BoardEvent => {
      const { item } = t, width = item.place.w * COLUMN_PX;
      const rows = item.type === "sketch" ? rowsFor(sketchHeight(item, width)) : item.type === "write" ? rowsFor(wordsSize(item.kind === "formula" ? `$${item.text}$` : item.text, TYPE_PX[item.kind], width - 28).h) : item.place.h ?? 8;
      const rect = t.rect ?? resolvePlace(item.place, placed, rows);
      placed.push({ id: t.id, rect });
      return { type: "placed", id: t.id, rect };
    });
    lines.push(`--- ${text}`);
    for (const it of items.slice(had)) {
      lines.push(it.type === "say" ? `  "${it.text}"${it.at ? ` [${it.at}]` : ""}`
        : it.type === "sketch" ? `  SKETCH ${it.id} ${it.units.join("x")}\n${it.strokes.map((s) => `      ${strokeText(s)}`).join("\n")}` : it.type === "draw" ? `  DRAW ${it.id}\n${it.strokes.map((s) => `      ${strokeText(s)}`).join("\n")}`
          : it.type === "mark" || it.type === "rub" ? `  ${JSON.stringify({ ...it, turn: undefined, seq: undefined })}` : it.type === "write" ? `  WRITE ${it.id} ${it.kind}: ${it.text}` : `  ${it.type} ${"id" in it ? it.id : ""}`);
    }
  }
  const { readLog } = await import("@/lib/board/log");
  const told = (await readLog(board.id)).split("\n").filter((l) => /^- (Changed|Not carried out)/i.test(l) || /wasn't drawn|leaves s|covers/.test(l));
  return { n, topic, items, first, rejected, told, lines };
}

await seedCourse("bio", biology, SLIDE_TEMPLATES_MD);
const picked = TOPICS.map((t, i) => [t, i + 1] as const).slice(Number(from) - 1, Number(to));
const runs = await Promise.all(picked.map(([t, n]) => one(t, n)));
writeFileSync(out, `${JSON.stringify(runs, null, 1)}\n`);
for (const r of runs) {
  console.log(`\n===== ${r.n}. ${r.topic}   (first words after ${r.first.join(" and ")} ms)`);
  console.log(r.lines.join("\n"));
  for (const t of [...new Set([...r.told, ...r.rejected])]) console.log(`  !! ${t}`);
}
const strokes = runs.flatMap((r) => r.items.flatMap((i) => (i.type === "sketch" || i.type === "draw" ? i.strokes : [])));
console.log(`\n${runs.length} boards, ${runs.filter((r) => r.items.some((i) => i.type === "sketch")).length} with a sketch, ${strokes.length} strokes, ${runs.reduce((s, r) => s + r.told.length, 0)} complaints`);
process.exit(0);
