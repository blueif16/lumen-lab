// Can the model write 3D labs from the guide? Asks it for one 3D lab on each of a few topics, as a job would: the widget
// kit, the 3D part (LAB_3D_MD) and the list of our assets as the system prompt, and a brief as the message. Checks each
// with checkWidget and saves them for /dev/lab3d, where tests/lab3d/peek.ts and drive.ts try them in a browser.
//
//   LEARNEASE_DATA_DIR=<your data dir> pnpm tsx --env-file=.env.local tests/lab3d/try-model.ts [name of the run] [rounds]
//
// Calls Fireworks (role board, the job's role and budget), so it is a script, never a test.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { listAssets } from "../../lib/assets/store";
import { widgetSpecSchema } from "../../lib/board/types";
import { callModel } from "../../lib/fireworks";
import { assetListMd, checkWidget, LAB_3D_MD, WIDGET_KIT_MD } from "../../lib/widgets";

// Briefs as the board would write them for a job: what it must show and do. The first two are the demo labs;
// the last three are walks, flows and practice on a thing with named parts.
const TOPICS = [
  "For a course on vision-language-action models: a robot arm with a base that turns, a shoulder, an elbow and a wrist, and a two-finger gripper. A slider per joint and one that opens the gripper, a target cube on the table, and readouts of the joint angles and how far the gripper is from the cube.",
  "The human skull, using our skull model: its main bones and openings labelled, a cut that opens it to show the cranial cavity, and tapping a part says what it is. Tapping the skull also plays the heartbeat, which is the sound you hear inside your head when it is quiet.",
  "Why there are seasons: the Earth going round the Sun with its axis tilted, a slider for the day of the year, and a readout of how high the noon Sun stands at 50° north.",
  "Two gears in mesh: a small one driving a big one. Sliders for the teeth on each, a button to run them, and readouts of the gear ratio and the big gear's speed.",
  "The human heart in 3D, with our heart model: a guided walk over its chambers and great vessels, one at a time with what each does, and then a practice where the student has to find them.",
  "How air gets in, in 3D, on our skull model: air flowing in through the nose along its way, shown step by step so it can be stopped and slowed down, with the openings it passes named.",
  "A retractable ballpoint pen in 3D, taken apart: barrel, push button, spring, ink refill and tip slide out along the pen, tapping one says what it does, and at the end the student finds the part that does a given job.",
];
const ROUNDS = Number(process.argv[3] ?? 1);
const SYSTEM = `${WIDGET_KIT_MD}\n\n${LAB_3D_MD}\n\n${assetListMd(await listAssets(null))}\n\nWrite one 3D lab (kind "lab", "stage": "3d") from the brief the student's companion gives, as JSON: {"kind", "title", "data"}. It gets about 700 by 440 pixels on the board.`;
const OUT = path.join(import.meta.dirname, "model-runs");

async function one(topic: string, round: number) {
  const started = performance.now();
  try {
    const { text, record } = await callModel({
      role: "board",
      system: SYSTEM,
      user: topic,
      affinityKey: "lab3d:try-model",
      schema: z.toJSONSchema(widgetSpecSchema),
    });
    let widget: unknown = null;
    let issues: string[] | null = null;
    try {
      widget = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
      const check = checkWidget(widget);
      if (!check.ok) issues = check.issues;
      else if ((check.spec.data as { stage?: string }).stage !== "3d") issues = ["not a 3D lab"];
    } catch (e) {
      issues = [`not JSON: ${(e as Error).message}`];
    }
    return { round, topic, raw: text, widget, issues, ms: Math.round(performance.now() - started), tokens: record.completionTokens, model: record.servedModel };
  } catch (e) {
    return { round, topic, raw: "", widget: null, issues: [`the call failed: ${(e as Error).message}`], ms: Math.round(performance.now() - started), tokens: null, model: null };
  }
}

const runs: Awaited<ReturnType<typeof one>>[] = [];
for (let round = 1; round <= ROUNDS; round++) runs.push(...(await Promise.all(TOPICS.map((t) => one(t, round)))));
// Nothing came back at all (the plan has ended, no network): what the model wrote last stays what /dev/lab3d shows.
if (runs.every((r) => !r.raw)) {
  console.log(`Not one of ${runs.length} calls worked, so nothing is saved. The first said: ${runs[0].issues}`);
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
const name = process.argv[2] ?? new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
for (const file of ["latest.json", `${name}.json`]) writeFileSync(path.join(OUT, file), `${JSON.stringify(runs, null, 2)}\n`);
runs.forEach((r, i) => {
  console.log(`\nmodel-${i + 1} (round ${r.round}): ${r.topic.slice(0, 70)}…\n${r.ms} ms, ${r.tokens} tokens, ${r.model}`);
  console.log(r.issues ? `checkWidget: ${r.issues.join(" | ")}` : "checkWidget: ok");
});
console.log(`\n${runs.filter((r) => !r.issues).length} of ${runs.length} passed checkWidget. Saved as ${name}.json and latest.json in ${OUT}`);
