// Can the model write a problem worked out line by line from WIDGET_KIT_MD alone? One for each of a few topics, chosen so that
// an equation, a calculation with units, a reaction, a sentence, a proof and a program all come up, with nothing said about
// how to ask. Each is checked with checkWidget and saved for /dev/widgets.
//
//   LEARNEASE_DATA_DIR=<your data dir> pnpm tsx --env-file=.env.local tests/widgets/try-steps.ts [name of the run]
//
// Calls Fireworks (role board), so it is a script, never a test.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { widgetSpecSchema } from "../../lib/board/types";
import { callModel } from "../../lib/fireworks";
import { checkWidget, WIDGET_KIT_MD } from "../../lib/widgets";
import { asks, stepsLogic, type StepsData } from "../../lib/widgets/kinds/steps";

const TOPICS = [
  "Solving a quadratic equation by factoring",
  "How long 1.5 litres of water take to boil in a 2000 W kettle",
  "Balancing the burning of propane",
  "Den Satz „Der Koch schneidet das Gemüse“ ins Passiv Perfekt setzen",
  "Why the square root of 2 is not a fraction",
  "用手算一遍冒泡排序：[3, 1, 2]",
];
const SYSTEM = `${WIDGET_KIT_MD}\nWrite one widget of the kind "steps" about what the student names, as JSON: {"kind", "title", "data", "marks"}.`;
const OUT = path.join(import.meta.dirname, "model-runs");

const runs = await Promise.all(TOPICS.map(async (topic) => {
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  try {
    const { text, record } = await callModel({ role: "board", system: SYSTEM, user: topic, affinityKey: "widgets:try-steps", schema: z.toJSONSchema(widgetSpecSchema) });
    try {
      const widget: unknown = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
      const check = checkWidget(widget);
      return { topic, raw: text, widget, issues: check.ok ? null : check.issues, ms: ms(), tokens: record.completionTokens, model: record.servedModel };
    } catch (e) {
      return { topic, raw: text, widget: null, issues: [`not JSON: ${(e as Error).message}`], ms: ms(), tokens: record.completionTokens, model: record.servedModel };
    }
  } catch (e) {
    return { topic, raw: "", widget: null, issues: [`the call failed: ${(e as Error).message}`], ms: ms(), tokens: null, model: null };
  }
}));

mkdirSync(OUT, { recursive: true });
const name = process.argv[2] ?? `steps-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
for (const file of ["latest.json", `${name}.json`]) writeFileSync(path.join(OUT, file), `${JSON.stringify(runs, null, 2)}\n`);
for (const r of runs) {
  console.log(`\n## ${r.topic}\n${r.ms} ms, ${r.tokens} tokens, ${r.model}\n${r.issues ? `checkWidget: ${r.issues.join(" | ")}` : "checkWidget: ok"}`);
  const check = checkWidget(r.widget);
  if (!check.ok) continue;
  const data = check.spec.data as StepsData;
  // What to look at: does each line ask something worth asking, and can the eye follow from one line to the next?
  for (const problem of data.again ? [data, data.again] : [data]) {
    console.log(problem.problem);
    for (const line of problem.lines) {
      const how = asks(line);
      const typed = stepsLogic.gapsOf(line.line).map((g) => stepsLogic.gapKind(g)?.kind).join(", ");
      console.log(`  ${line.do ?? "(start)"} -> ${line.line}${how ? `   [asks: ${how}${typed ? `, ${typed}` : ""}]` : ""}`);
    }
  }
}
console.log(`\n${runs.filter((r) => !r.issues).length} of ${runs.length} passed checkWidget. Saved as ${name}.json and latest.json in ${OUT}`);
