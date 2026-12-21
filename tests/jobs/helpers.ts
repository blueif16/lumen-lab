// Widgets as a job writes them, and a scripted model that answers turns and jobs apart. Nothing here knows a course.
import type { CallOptions } from "../../lib/fireworks";
import type { JobStreamEvent } from "../../lib/board/types";
import { checkWidget } from "../../lib/widgets";
import type { Reply } from "../orchestrator/fake-model";

/** A lab in the widget kit's shape: controls, readouts and a script, in that order. */
export const lab = (title = "Chunks and the arm", data: Record<string, unknown> = {}) => JSON.stringify({
  kind: "lab", title, data: {
    view: { x: [0, 10], y: [0, 5] },
    controls: [{ type: "slider", id: "h", label: "Chunk length", min: 1, max: 50 }, { type: "button", id: "go", label: "Run" }],
    readouts: [{ id: "wait", label: "Time waiting", unit: "s" }],
    script: "draw((v) => { line(0, 0, v.h, 1); show('wait', 1); });",
    ...data,
  },
});
export const quiz = (title = "Check yourself", questions = ["Why a chunk?", "What waits?"]) => JSON.stringify({
  kind: "quiz", title, data: { questions: questions.map((question) => ({ question, options: [{ text: "a", right: true, why: "yes" }, { text: "b", why: "no" }, { text: "c", why: "no" }] })) },
});
export const cards = (title = "Terms") => JSON.stringify({ kind: "flashcards", title, data: { cards: [{ front: "chunk", back: "H targets" }, { front: "VLA", back: "a model" }] } });

/** A widget as the kit's check gives it back, with its defaults filled in: what is saved and sent to the page. */
export function spec(json: string) {
  const checked = checkWidget(JSON.parse(json));
  if (!checked.ok) throw new Error(checked.issues.join("; "));
  return checked.spec;
}

/** A repair's call: it asks for the cause first, then the widget. */
export const isRepair = (o: CallOptions) => JSON.stringify(o.schema ?? {}).includes('"cause"');
/** A repair's reply: the cause it found, then the widget. */
export const fixed = (widget: string, cause = "It read a control that isn't there.") => JSON.stringify({ cause, widget: JSON.parse(widget) });

/** A job's call: its node key is the board's id, "/", its own id. */
export const isJob = (o: CallOptions) => !!o.nodeKey?.includes("/");
export const jobOf = (o: CallOptions) => o.nodeKey!.split("/")[1].split("#")[0];

/** One script for the role board: `turn` answers turns, `job` answers jobs. */
export const both = (turn: (o: CallOptions, nth: number) => Reply | Promise<Reply>, job: (o: CallOptions, nth: number) => Reply | Promise<Reply>) => {
  let turns = 0, jobs = 0;
  return (o: CallOptions) => (isJob(o) ? job(o, jobs++) : turn(o, turns++));
};

/** Every event of an SSE body. */
export async function sse<E = JobStreamEvent>(res: Response): Promise<E[]> {
  const text = await res.text();
  return text.split("\n\n").filter(Boolean).map((block) => JSON.parse(block.split("\n").find((l) => l.startsWith("data: "))!.slice(6)));
}

/** A promise and the function that settles it. */
export function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => { open = r; });
  return { opened, open };
}

/** Waits until `ok` holds, for at most `ms`: the tests don't depend on how busy the machine is. */
export async function until(ok: () => boolean | Promise<boolean>, ms = 5_000) {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error("waited too long");
    await new Promise((r) => setTimeout(r, 5));
  }
}
