// Can the model write pictures to look into from the guide alone? Asks for one picture on each of a few topics, half of them two
// states of one thing and half spots, checks each, and prints what it wrote. Nothing is made: it costs no picture.
//   LEARNEASE_DATA_DIR=<your data dir> pnpm exec tsx --env-file=.env.local tests/images/try-model.ts
// Calls Fireworks (role board), so it is a script, never a test. The spots' part of the guide is given here also while PLACES_ON
// is off, to try it before it is turned on. Not run yet: the model answers 402 since Dec 24, 2026.
import { z } from "zod";
import { widgetSpecSchema } from "../../lib/board/types";
import { callModel } from "../../lib/fireworks";
import { IMAGE_GUIDE_MD, SPOTS_MD } from "../../lib/images/guide";
import { PLACES_ON, type ImageData } from "../../lib/images/schema";
import { checkWidget, WIDGET_KIT_MD } from "../../lib/widgets";

const TOPICS: { topic: string; want: (d: ImageData) => string | null }[] = [
  { topic: "Show me a healthy tooth and one with decay, so I can compare them", want: (d) => (!d.compare ? "no compare" : d.source === "generated" && !/half/i.test(d.prompt) ? "the prompt names no halves" : null) },
  { topic: "Ein Laubwald im Sommer und derselbe Wald im Winter, zum Vergleichen", want: (d) => (d.compare ? null : "no compare") },
  { topic: "A Roman kitchen: let me discover for myself how they cooked", want: (d) => (!d.spots ? "no spots" : !d.find ? "no find" : d.spots.some((s) => !s.look) ? "a spot without look" : null) },
  { topic: "带我一步一步看看自行车的各个部件", want: (d) => (!d.spots ? "no spots" : null) },
];
const system = `${WIDGET_KIT_MD}\n\n${IMAGE_GUIDE_MD}${PLACES_ON ? "" : `\n\n${SPOTS_MD}`}\n\nWrite one widget of the kind "image" about what the student asks for, as JSON: {"kind", "title", "data"}.`;

const runs = await Promise.all(TOPICS.map(async ({ topic, want }) => {
  try {
    const { text, record } = await callModel({ role: "board", system, user: topic, affinityKey: "images:try-model", schema: z.toJSONSchema(widgetSpecSchema) });
    const spec: unknown = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
    const check = checkWidget(spec);
    const placed = ((spec as { data?: { spots?: { at?: unknown }[] } }).data?.spots ?? []).some((s) => s.at);
    const why = !check.ok ? check.issues.join(" | ") : want(check.spec.data as ImageData) ?? (placed ? "it made up places" : null);
    return { topic, ok: !why, why, text, ms: Math.round(record.totalMs) };
  } catch (e) {
    return { topic, ok: false, why: `the call failed: ${(e as Error).message.slice(0, 200)}`, text: "", ms: 0 };
  }
}));
for (const r of runs) console.log(`\n## ${r.topic}\n${r.ok ? "ok" : `NOT OK: ${r.why}`} (${r.ms} ms)\n${r.text}`);
console.log(`\n${runs.filter((r) => r.ok).length} of ${runs.length} good`);
process.exit(0);
