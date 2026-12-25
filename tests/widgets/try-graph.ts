// Can the model write graphs from the guide alone? Asks it for one graph on each of a few topics, in the languages people
// learn in, checks each with checkWidget and saves them for /dev/widgets.
//
//   LEARNEASE_DATA_DIR=<your data dir> pnpm tsx --env-file=.env.local tests/widgets/try-graph.ts [name of the run]
//
// Calls Fireworks (role board), so it is a script, never a test. Not run yet (Dec 24, 2026: the model was refused, 402).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { widgetSpecSchema } from "../../lib/board/types";
import { callModel } from "../../lib/fireworks";
import { checkWidget, WIDGET_KIT_MD } from "../../lib/widgets";

const TOPICS = [
  "What a, b and c do to the parabola y = ax² + bx + c",
  "How a cup of coffee cools down. They should draw it first.",
  "The slope of a curve at one point, as the limit of a secant",
  "Which baskets of bread and cheese 20 euros can buy",
  "The line of best fit through hours of study and test scores",
  "Wofür eine Familie ihr Geld im Monat ausgibt. Sie sollen erst schätzen.",
  "正弦函数的振幅和周期",
  "1/x and why it has no value at 0",
];
const SYSTEM = `${WIDGET_KIT_MD}\nWrite one widget of the kind "graph" about what the student names, in their language, as JSON: {"kind", "title", "data"}.`;
const OUT = path.join(import.meta.dirname, "model-runs");

async function one(topic: string) {
  const started = performance.now();
  try {
    const { text, record } = await callModel({ role: "board", system: SYSTEM, user: topic, affinityKey: "widgets:try-graph", schema: z.toJSONSchema(widgetSpecSchema) });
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
const name = process.argv[2] ?? `graph-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
for (const file of ["latest.json", `${name}.json`]) writeFileSync(path.join(OUT, file), `${JSON.stringify(runs, null, 2)}\n`);
for (const r of runs) console.log(`\n## ${r.topic}\n${r.ms} ms, ${r.tokens} tokens, ${r.model}\n${r.issues ? `checkWidget: ${r.issues.join(" | ")}` : "checkWidget: ok"}`);
console.log(`\n${runs.filter((r) => !r.issues).length} of ${runs.length} passed checkWidget. Saved as ${name}.json in ${OUT}`);
