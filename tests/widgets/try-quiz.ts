// Can the model write the quiz's nine types from WIDGET_KIT_MD alone? Asks for one quiz on each of six topics from six
// subjects, in the words he would be asked in, with nothing said about types. It prints which types the model picked, what
// checkWidget says, and saves them for /dev/widgets like try-model.ts does.
//
//   LEARNEASE_DATA_DIR=<your data dir> pnpm tsx --env-file=.env.local tests/widgets/try-quiz.ts [name of the run]
//
// Calls Fireworks (role board), so it is a script, never a test. Not run yet: on 2026-12-24 Fireworks answered 402.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { widgetSpecSchema } from "../../lib/board/types";
import { callModel } from "../../lib/fireworks";
import { checkWidget, WIDGET_KIT_MD, type QuizData } from "../../lib/widgets";

const ASKED = [
  "Quiz me on how a bill becomes a law.",
  "Can you check whether I really get fractions? I always mess up adding them.",
  "Frag mich zu den Teilen einer Pflanzenzelle ab, bitte auf Deutsch.",
  "I have a test on the French Revolution tomorrow. What should I be able to answer?",
  "Give me something to practise free fall with, not just multiple choice.",
  "考考我光合作用。",
];
const SYSTEM = `${WIDGET_KIT_MD}\nWrite one widget of the kind "quiz" for what the student asks, in their language, as JSON: {"kind", "title", "data", "marks"}.`;
const name = process.argv[2] ?? `quiz-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
if (!/^\w[\w-]*$/.test(name)) throw new Error("usage: pnpm tsx --env-file=.env.local tests/widgets/try-quiz.ts [name of the run], in letters, digits and -");
const OUT = path.join(import.meta.dirname, "model-runs");

async function one(topic: string) {
  const started = performance.now();
  const took = () => Math.round(performance.now() - started);
  try {
    const { text, record } = await callModel({ role: "board", system: SYSTEM, user: topic, affinityKey: "widgets:try-quiz", schema: z.toJSONSchema(widgetSpecSchema) });
    const said = { topic, raw: text, ms: took(), tokens: record.completionTokens, model: record.servedModel };
    try {
      const widget: unknown = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
      const check = checkWidget(widget);
      return { ...said, widget, issues: check.ok ? null : check.issues, types: check.ok ? (check.spec.data as QuizData).questions.map((q) => q.type) : [] };
    } catch (e) {
      return { ...said, widget: null, issues: [`not JSON: ${(e as Error).message}`], types: [] };
    }
  } catch (e) {
    return { topic, raw: "", widget: null, issues: [`the call failed: ${(e as Error).message}`], types: [], ms: took(), tokens: null, model: null };
  }
}

const runs = await Promise.all(ASKED.map(one));
// The dev page shows the latest run, so one in which the model never answered doesn't take the place of a real one.
const answered = runs.some((r) => r.model);
const files = answered ? [`${name}.json`, "latest.json"] : [];
mkdirSync(OUT, { recursive: true });
for (const file of files) writeFileSync(path.join(OUT, file), `${JSON.stringify(runs, null, 2)}\n`);
for (const r of runs) console.log(`\n## ${r.topic}\n${r.ms} ms, ${r.tokens} tokens, ${r.model}\n${r.issues ? `checkWidget: ${r.issues.join(" | ")}` : `types: ${r.types.join(", ")}`}`);
console.log(`\n${runs.filter((r) => !r.issues).length} of ${runs.length} passed checkWidget, with ${new Set(runs.flatMap((r) => r.types)).size} of the 9 types between them. ${answered ? `Saved as ${files.join(" and ")} in ${OUT}` : "The model never answered, so nothing is saved."}`);
