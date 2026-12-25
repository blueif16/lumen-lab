// Can the model write concept maps from WIDGET_KIT_MD alone? As try-model.ts does for the older kinds: the guide and one line
// of task, and nothing about the topic beyond its name. Checks each with checkWidget, says how much of the kind it used, and
// saves them in model-runs/concepts-latest.json.
//
//   pnpm tsx --env-file=.env.local tests/widgets/try-concepts.ts
//
// Calls Fireworks (role board), so it is a script, never a test.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { widgetSpecSchema } from "../../lib/board/types";
import { callModel } from "../../lib/fireworks";
import { checkWidget, WIDGET_KIT_MD } from "../../lib/widgets";
import type { ConceptsData } from "../../lib/widgets/kinds/concepts";

const TOPICS = [
  "What led to the First World War. Leave the student two things to work out.",
  "What belongs to a healthy soil",
  "How a vaccine protects you. Build the map up while you talk.",
  "Warum Eis auf dem Wasser schwimmt. Eine Verbindung soll der Schüler selbst finden.",
  "通货膨胀是怎么来的，又会带来什么",
];
const SYSTEM = `${WIDGET_KIT_MD}\nWrite one widget of the kind "concepts" about what the student names, in their language, as JSON: {"kind", "title", "data", "marks"}.`;

const runs = await Promise.all(TOPICS.map(async (topic) => {
  const started = performance.now();
  const took = () => Math.round(performance.now() - started);
  try {
    const { text, record } = await callModel({ role: "board", system: SYSTEM, user: topic, affinityKey: "widgets:try-model", schema: z.toJSONSchema(widgetSpecSchema) });
    try {
      const widget: unknown = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
      const check = checkWidget(widget);
      return { topic, raw: text, widget, issues: check.ok ? null : check.issues, data: check.ok ? (check.spec.data as unknown as ConceptsData) : null, ms: took(), tokens: record.completionTokens };
    } catch (e) {
      return { topic, raw: text, widget: null, issues: [`not JSON: ${(e as Error).message}`], data: null, ms: took(), tokens: record.completionTokens };
    }
  } catch (e) {
    return { topic, raw: "", widget: null, issues: [`the call failed: ${(e as Error).message}`], data: null, ms: took(), tokens: null };
  }
}));

const OUT = path.join(import.meta.dirname, "model-runs");
mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "concepts-latest.json"), `${JSON.stringify(runs.map(({ topic, raw, widget, issues, ms, tokens }) => ({ topic, raw, widget, issues, ms, tokens })), null, 2)}\n`);
for (const { topic, issues, data, ms, tokens } of runs) {
  console.log(`\n## ${topic}\n${ms} ms, ${tokens} tokens`);
  if (!data) { console.log(`checkWidget: ${issues?.join(" | ")}`); continue; }
  const open = [...data.ideas, ...data.links].filter((t) => t.not.length).length;
  console.log(`ok: ${data.ideas.length} ideas, ${data.links.length} links, ${open} open, ${data.links.filter((l) => l.find !== null).length} to find, starts with ${data.start}${data.end ? `, ends "${data.end}"` : ""}`);
}
console.log(`\n${runs.filter((r) => r.data).length} of ${runs.length} passed checkWidget.`);
