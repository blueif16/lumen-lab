// Can the model write flashcards from WIDGET_KIT_MD alone? One deck for each of a few topics, chosen so that words in two
// languages, formulas, gaps, terms and another alphabet all come up, with nothing said about which of them to use. Each is
// checked with checkWidget and saved for /dev/widgets.
//
//   LEARNEASE_DATA_DIR=<your data dir> pnpm tsx --env-file=.env.local tests/widgets/try-cards.ts [name of the run]
//
// Calls Fireworks (role board), so it is a script, never a test.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { widgetSpecSchema } from "../../lib/board/types";
import { callModel } from "../../lib/fireworks";
import { checkWidget, WIDGET_KIT_MD, type FlashcardsData } from "../../lib/widgets";

const TOPICS = [
  "Eight Spanish words for things in a bathroom",
  "The formulas for motion with constant acceleration",
  "Which vitamins do what",
  "中国的四大发明",
  "Linking words in English essays, practised in sentences",
];
const SYSTEM = `${WIDGET_KIT_MD}\nWrite one widget of the kind "flashcards" about what the student names, as JSON: {"kind", "title", "data", "marks"}.`;
const OUT = path.join(import.meta.dirname, "model-runs");

const runs = await Promise.all(TOPICS.map(async (topic) => {
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  try {
    const { text, record } = await callModel({ role: "board", system: SYSTEM, user: topic, affinityKey: "widgets:try-cards", schema: z.toJSONSchema(widgetSpecSchema) });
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
const name = process.argv[2] ?? `cards-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
for (const file of ["latest.json", `${name}.json`]) writeFileSync(path.join(OUT, file), `${JSON.stringify(runs, null, 2)}\n`);
for (const r of runs) {
  console.log(`\n## ${r.topic}\n${r.ms} ms, ${r.tokens} tokens, ${r.model}\n${r.issues ? `checkWidget: ${r.issues.join(" | ")}` : "checkWidget: ok"}`);
  const check = checkWidget(r.widget);
  if (!check.ok) continue;
  const { cards, both } = check.spec.data as FlashcardsData;
  const having = (key: "answers" | "example" | "hook") => cards.filter((c) => c[key]).length;
  console.log(`${cards.length} cards${both ? ", both ways" : ""}: ${cards.filter((c) => c.front.includes("{{")).length} with a gap, ${having("answers")} with other answers, ${having("example")} with an example, ${having("hook")} with a hook`);
}
console.log(`\n${runs.filter((r) => !r.issues).length} of ${runs.length} passed checkWidget. Saved as ${name}.json and latest.json in ${OUT}`);
