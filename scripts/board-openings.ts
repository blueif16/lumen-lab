// How he opens a board, across ways of asking: each opening on a fresh board on slide 1, titled with its words as P0's board
// act does (the topic is the title and what the board is for). An opening that doesn't say what to work on should get one
// sentence on what they can do here and a question about what they want (at most three lines, the last a question; writing
// the choices on the board is fine); one that names a thing to learn should start on it. Prints each first turn and how
// many went as the instructions say.
//   LEARNEASE_DATA_DIR=<a folder of its own> pnpm tsx --env-file=.env.local scripts/board-openings.ts [times]
import type { StreamItem } from "../lib/board/types";
import { liveCourse } from "./live-courses";

const lib = await import("../lib/sessions");
const store = await import("../lib/board/store");
const { startTurn } = await import("../lib/agents/board");

const ASK = ["let's do this one interactively", "teach me this interactively", "can we work through this on the board?", "I want to try this hands-on", "let's go to the board"];
const TEACH = ["why does the action come out as a chunk?", "walk me through how the instruction gets tokenized", "How a VLA turns camera images, the arm's state and an instruction into joint targets"];
const times = Number(process.argv[2] ?? 1);

const session = await lib.createSession(await liveCourse("vla"));
await lib.warmedUp(session.id);
const slide = session.nodes.find((n) => n.label === "1")!;

async function open(text: string) {
  const boardId = (await store.createBoard({ sessionId: session.id, nodeId: slide.id, title: text })).id;
  const items: StreamItem[] = [];
  const t0 = performance.now();
  await (await startTurn(boardId, { input: { source: "open", text }, events: [] }, (e) => { if (e.type === "item") items.push(e.item); })).finished;
  const says = items.flatMap((i) => (i.type === "say" ? [i.text] : []));
  const wrote = items.filter((i) => i.type === "write" || i.type === "widget" || i.type === "job").length;
  const asked = says.length <= 3 && /\?\s*$/.test(says.at(-1) ?? "");
  return { asked, says, wrote, ms: Math.round(performance.now() - t0) };
}

let right = 0, all = 0;
for (let n = 0; n < times; n++) {
  for (const [text, should] of [...ASK.map((t) => [t, true] as const), ...TEACH.map((t) => [t, false] as const)]) {
    const r = await open(text);
    const ok = r.asked === should;
    right += ok ? 1 : 0;
    all++;
    console.log(`${ok ? "ok   " : "WRONG"} "${text}": ${r.asked ? `asked (${r.wrote} written)` : `taught (${r.says.length} says, ${r.wrote} written)`} in ${(r.ms / 1000).toFixed(2)} s: ${r.says.join(" ").slice(0, 200)}`);
  }
}
console.log(`\n${right} of ${all} as the instructions say`);
process.exit(0);
