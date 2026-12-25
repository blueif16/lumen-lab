// Can the model write timelines from WIDGET_KIT_MD alone? As tests/widgets/try-model.ts, for this kind: one for each topic,
// with the guide and one line of task as the system prompt, checked with checkWidget. What it wrote goes to
// tests/widgets/model-runs/timeline.json, with what checkWidget had to say.
//
//   LEARNEASE_DATA_DIR=<your data dir> pnpm tsx --env-file=.env.local tests/widgets/try-timeline.ts
//
// Calls Fireworks (role board), so it is a script, never a test. Not run yet: the plan had ended on Dec 24, 2026.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { widgetSpecSchema } from "../../lib/board/types";
import { callModel } from "../../lib/fireworks";
import { checkWidget, WIDGET_KIT_MD } from "../../lib/widgets";

/** One for each thing it can be: dates with practice, hours, long ago, stages, another language, years BC with lanes, clock times. */
const TOPICS = [
  "How the printing press changed Europe. Let me place some of it myself.",
  "The four phases of the cell cycle and how long each takes",
  "The great extinctions in the history of life",
  "How a bill becomes a law, and quiz me on the order",
  "Die wichtigsten Stationen der deutschen Wiedervereinigung",
  "Rome from the kings to the last emperor in the west: who ruled when",
  "The night the Titanic sank, hour by hour",
];
const SYSTEM = `${WIDGET_KIT_MD}\nWrite one widget of the kind "timeline" about what the student names, as JSON: {"kind", "title", "data", "marks"}.`;
const OUT = path.join(import.meta.dirname, "model-runs");

async function one(topic: string) {
  const started = performance.now();
  const took = () => Math.round(performance.now() - started);
  try {
    const { text, record } = await callModel({ role: "board", system: SYSTEM, user: topic, affinityKey: "widgets:try-timeline", schema: z.toJSONSchema(widgetSpecSchema) });
    let widget: unknown = null;
    let issues: string[] | null = null;
    try {
      widget = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
      const check = checkWidget(widget);
      if (!check.ok) issues = check.issues;
    } catch (e) {
      issues = [`not JSON: ${(e as Error).message}`];
    }
    return { topic, raw: text, widget, issues, ms: took(), tokens: record.completionTokens, model: record.servedModel };
  } catch (e) {
    return { topic, raw: "", widget: null, issues: [`the call failed: ${(e as Error).message}`], ms: took(), tokens: null, model: null };
  }
}

const runs = await Promise.all(TOPICS.map(one));
mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "timeline.json"), `${JSON.stringify(runs, null, 2)}\n`);
for (const r of runs) console.log(`\n## ${r.topic}\n${r.ms} ms, ${r.tokens} tokens, ${r.model}\n${r.issues ? `checkWidget: ${r.issues.join(" | ")}` : "checkWidget: ok"}`);
console.log(`\n${runs.filter((r) => !r.issues).length} of ${runs.length} passed checkWidget. Saved as timeline.json in ${OUT}`);
