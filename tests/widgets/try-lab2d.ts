// Can the model write labs that use the whole kit from the guide alone: a clock, a guess, goals, bodies, histograms? Asks it
// for one lab on each of a few topics, in the languages people learn in, checks each with checkWidget, says which of the new
// abilities it reached for, and saves them for /dev/widgets.
//
//   LEARNEASE_DATA_DIR=<your data dir> pnpm tsx --env-file=.env.local tests/widgets/try-lab2d.ts [name of the run]
//
// Calls Fireworks (role board), so it is a script, never a test. Not run yet (Dec 24, 2026: the model was refused, 402).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { widgetSpecSchema } from "../../lib/board/types";
import { callModel } from "../../lib/fireworks";
import { checkWidget, WIDGET_KIT_MD } from "../../lib/widgets";

const TOPICS = [
  "Why a longer pendulum swings more slowly. Let them say first how long the swing takes.",
  "Why a heavy and a light ball land together",
  "How often heads comes up in 10, 100 and 1000 throws of a coin",
  "The area under a speed curve is the distance",
  "How two forces on a sledge add up to one",
  "Wie sich ein Gerücht in einer Schule ausbreitet. Sie sollen die Kurve zuerst zeichnen.",
  "为什么弹簧上挂的东西越重，摆动就越慢",
  "Elastic and inelastic collisions of two carts",
];
const NEW = ["clock", "graph", "predict", "goals"] as const;
const KIT = ["vector", "area", "field", "heat", "histogram", "coil", "gear", "track", "trail", "world", "start", "stop", "grip", "random", "normal"];
const SYSTEM = `${WIDGET_KIT_MD}\nWrite one widget of the kind "lab" about what the student names, in their language, as JSON: {"kind", "title", "data"}.`;
const OUT = path.join(import.meta.dirname, "model-runs");

async function one(topic: string) {
  const started = performance.now();
  const took = () => Math.round(performance.now() - started);
  try {
    const { text, record } = await callModel({ role: "board", system: SYSTEM, user: topic, affinityKey: "widgets:try-lab2d", schema: z.toJSONSchema(widgetSpecSchema) });
    let widget: { data?: Record<string, unknown> } | null = null;
    let issues: string[] | null = null;
    try {
      widget = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
      const check = checkWidget(widget);
      if (!check.ok) issues = check.issues;
    } catch (e) {
      issues = [`not JSON: ${(e as Error).message}`];
    }
    const data = widget?.data ?? {};
    const script = String(data.script ?? "");
    const used = [...NEW.filter((k) => (Array.isArray(data[k]) ? data[k].length : data[k])), ...KIT.filter((k) => new RegExp(`\\b${k}\\(`).test(script))];
    return { topic, raw: text, widget, issues, used, lines: script.split("\n").length, ms: took(), tokens: record.completionTokens, model: record.servedModel };
  } catch (e) {
    return { topic, raw: "", widget: null, issues: [`the call failed: ${(e as Error).message}`], used: [], lines: 0, ms: took(), tokens: null, model: null };
  }
}

const runs = await Promise.all(TOPICS.map(one));
mkdirSync(OUT, { recursive: true });
const name = process.argv[2] ?? `lab2d-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
for (const file of ["latest.json", `${name}.json`]) writeFileSync(path.join(OUT, file), `${JSON.stringify(runs, null, 2)}\n`);
for (const r of runs) console.log(`\n## ${r.topic}\n${r.ms} ms, ${r.tokens} tokens, ${r.lines} lines, ${r.model}\nuses: ${r.used.join(", ") || "nothing new"}\n${r.issues ? `checkWidget: ${r.issues.join(" | ")}` : "checkWidget: ok"}`);
console.log(`\n${runs.filter((r) => !r.issues).length} of ${runs.length} passed checkWidget. Saved as ${name}.json in ${OUT}`);
