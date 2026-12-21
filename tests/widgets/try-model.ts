// Can the model write labs from WIDGET_KIT_MD alone? Asks it for one lab on each of a few topics, with the guide and one
// line of task as the system prompt and nothing about the topic beyond its name, then checks each with checkWidget and
// saves them for /dev/widgets, where tests/widgets/drive.ts tries them in a browser.
//
//   LEARNEASE_DATA_DIR=<your data dir> pnpm tsx --env-file=.env.local tests/widgets/try-model.ts [name of the run] [kind]
//
// The kind is "lab" unless named: "quiz" and "flashcards" try the guide's other two parts on the same topics.
//
// Calls Fireworks (role board), so it is a script, never a test.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { widgetSpecSchema } from "../../lib/board/types";
import { callModel } from "../../lib/fireworks";
import { checkWidget, WIDGET_KIT_MD } from "../../lib/widgets";

const TOPICS = [
  "How the length of a pendulum sets how long one swing takes",
  "What the wavelength of a wave is",
  "How the angle you throw a ball at changes how far it goes",
  "Supply and demand: where the price settles, and what happens when demand rises",
];
const KIND = z.enum(["lab", "quiz", "flashcards"]).parse(process.argv[3] ?? "lab");
const SYSTEM = `${WIDGET_KIT_MD}\nWrite one widget of the kind "${KIND}" about what the student names, as JSON: {"kind", "title", "data"}.`;
const OUT = path.join(import.meta.dirname, "model-runs");

async function one(topic: string) {
  const started = performance.now();
  try {
    const { text, record } = await callModel({
      role: "board",
      system: SYSTEM,
      user: topic,
      affinityKey: "widgets:try-model",
      schema: z.toJSONSchema(widgetSpecSchema),
    });
    let widget: unknown = null;
    let issues: string[] | null = null;
    try {
      widget = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
      const check = checkWidget(widget);
      if (!check.ok) issues = check.issues;
    } catch (e) {
      issues = [`not JSON: ${(e as Error).message}`];
    }
    return { topic, raw: text, widget, issues, ms: Math.round(performance.now() - started), tokens: record.completionTokens, model: record.servedModel };
  } catch (e) {
    return { topic, raw: "", widget: null, issues: [`the call failed: ${(e as Error).message}`], ms: Math.round(performance.now() - started), tokens: null, model: null };
  }
}

const runs = await Promise.all(TOPICS.map(one));
mkdirSync(OUT, { recursive: true });
const name = process.argv[2] ?? new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
for (const file of ["latest.json", `${name}.json`]) writeFileSync(path.join(OUT, file), `${JSON.stringify(runs, null, 2)}\n`);
for (const r of runs) {
  console.log(`\n## ${r.topic}\n${r.ms} ms, ${r.tokens} tokens, ${r.model}`);
  console.log(r.issues ? `checkWidget: ${r.issues.join(" | ")}` : "checkWidget: ok");
}
console.log(`\n${runs.filter((r) => !r.issues).length} of ${runs.length} passed checkWidget. Saved as ${name}.json and latest.json in ${OUT}`);
