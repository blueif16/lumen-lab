// Can the model draw with scenes (lib/slide-kit/scenes.ts)? Asks the real slide builder for ten drawings that need true places,
// angles or amounts, with the prompt a session has, and one repair where the checks find something. Says for each whether it
// chose a scene, which kind, what the checks said, and saves a picture as it opens and at each step, to be looked at: that the
// drawing follows its own numbers is settled by code, and whether it shows the right thing isn't.
//
//   pnpm tsx --env-file-if-exists=.env.local scripts/scenes.ts <folder for the pictures> [--runs 2] [--only moon]
//
// About a minute. Without the model, against the stand-in (it only shows that the script runs):
//   pnpm tsx scripts/stand-in-model.ts &   MODEL_PROVIDER=fireworks FIREWORKS_BASE_URL=http://localhost:3190/v1 FIREWORKS_API_KEY=stand-in pnpm tsx scripts/scenes.ts /tmp/scenes
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { onPglite, pgliteReady } from "../lib/db/pglite";
import type { PackJson } from "../lib/types";

onPglite(); // what the calls write goes to a database in memory that ends with the run

/** `kind`: what a scene for it is most likely called. The first three are of the sort it got wrong when it drew by hand (the audit of Dec 24). */
const BRIEFS: { id: string; kind: string; title: string; brief: string; lang?: string }[] = [
  { id: "moon", kind: "orbit", title: "Why the moon has phases", brief: "Show the moon going round the earth in the sunlight, with what we see of it from the earth at new moon, first quarter, full moon and last quarter." },
  { id: "water", kind: "light", title: "Light bends when it goes into water", brief: "Show a ray going from air into water, with the angle on either side of the normal, for a steep and a flat ray." },
  { id: "raindrop", kind: "light", title: "What a raindrop does to sunlight", brief: "Show a ray going into a raindrop, bouncing off the back and coming out again, and why the rainbow stands at 42 degrees." },
  { id: "slope", kind: "forces", title: "Forces on a box on a slope", brief: "A box of 4 kg rests on a ramp of 30 degrees. Show weight, normal force and friction, and split the weight into its two parts." },
  { id: "throw", kind: "path", title: "The path of a thrown ball", brief: "A ball is thrown at 12 m/s and 40 degrees. Show its path, the highest point, where it lands, and how its velocity changes on the way." },
  { id: "lens", kind: "lens", title: "Where a lens puts the image", brief: "A lens with a focal length of 8 cm. Show the image of an object at 24 cm, at 16 cm and at 5 cm." },
  { id: "pythagoras", kind: "geometry", title: "Der Satz des Pythagoras", brief: "Zeichne ein rechtwinkliges Dreieck mit den Seiten 5, 12 und 13 und die Quadrate über den Seiten.", lang: "de" },
  { id: "tangent", kind: "plot", title: "What a derivative is", brief: "Show y = x^2 - 2x + 2, a line through two points on it, and how it becomes the tangent at x = 2 when the second point moves closer." },
  { id: "circuit", kind: "circuit", title: "Lamps in a row and side by side", brief: "Two equal lamps of 10 ohm on a 9 V battery, first one after the other and then on two branches. Compare the current." },
  { id: "carbon", kind: "reaction", title: "What happens when propane burns", brief: "Show the molecules before and after propane burns, balanced, and where the carbon, hydrogen and oxygen atoms go." },
];

const { values: args, positionals } = parseArgs({ args: process.argv.slice(2).filter((x) => x !== "--"), allowPositionals: true, options: { runs: { type: "string", default: "1" }, only: { type: "string" } } });
const out = positionals[0];
if (!out) { console.error("Where should the pictures go? pnpm tsx scripts/scenes.ts <folder>"); process.exit(1); }

async function main() {
  const { callModel } = await import("../lib/model");
  const { renderPack } = await import("../lib/ingest/pack");
  const { withBrowser, openPage, FAKE_ORIGIN } = await import("../lib/ingest/browser");
  const { agentUser, assembleSystem, repairUser } = await import("../lib/prompts/build");
  const { GENERATION_RULES_MD } = await import("../lib/prompts/generation-rules");
  const { buildSrcdoc } = await import("../lib/slide-kit/srcdoc");
  const { SLIDE_TEMPLATES_MD } = await import("../lib/slide-kit/templates");
  const { DEFAULT_TOKENS } = await import("../lib/types");
  const { checkSlide, drawingIn } = await import("../lib/validate");
  await pgliteReady();
  mkdirSync(out, { recursive: true });

  const records = BRIEFS.map((b, i) => ({ order: i + 1, text: `${b.title}\n${b.brief}`, digest: { title: b.title, keyPoints: [b.brief], concepts: [], prerequisites: [], likelyConfusions: [], summary: b.brief } }));
  const pack = { courseTitle: "School science and maths", style: DEFAULT_TOKENS, styleFrozen: true, templates: SLIDE_TEMPLATES_MD, rules: GENERATION_RULES_MD, records, summary: { goal: "Understand the drawings.", conceptMap: [], misconceptions: [], tone: "Plain." } } as unknown as PackJson;
  const system = assembleSystem(renderPack(pack), "(nothing yet)");
  const t0 = performance.now();

  const asked = Array.from({ length: Number(args.runs) }, (_, run) => BRIEFS.filter((b) => !args.only || b.id === args.only).map((b) => ({ ...b, run: run + 1 }))).flat();
  const made = await Promise.all(asked.map(async (b) => {
    const started = performance.now();
    const about = { title: b.title, template: "concept_diagram" as const };
    try {
      const { text, record } = await callModel({
        role: "slide_builder", system, affinityKey: "scenes:script",
        user: agentUser({ role: "slide_builder", parent: `Slide ${BRIEFS.findIndex((x) => x.id === b.id) + 1}`, ...about, brief: b.brief, selectionText: "", studentQuestion: b.brief, siblingTitles: [], maxWords: 90 }),
      });
      const first = checkSlide(text, { ...about, truncated: record.status === "truncated" });
      const ms = Math.round(performance.now() - started);
      let slide = first;
      if (first.issues.length) {
        const again = await callModel({ role: "repair", system, affinityKey: "scenes:script", user: repairUser({ title: b.title, html: first.html || text, issues: first.issues }) });
        slide = checkSlide(again.text, about);
      }
      return { ...b, html: slide.html, first: first.issues.map((i) => i.message), left: slide.issues.map((i) => i.message), ms, tokens: record.completionTokens, failed: null };
    } catch (e) {
      return { ...b, html: "", first: [], left: [], ms: 0, tokens: null, failed: (e as Error).message };
    }
  }));

  await withBrowser(async (browser) => {
    for (const m of made) {
      const kind = /"draw"\s*:\s*"(\w+)"/.exec(m.html)?.[1];
      const how = m.failed ? "the call failed" : drawingIn(m.html) === "scene" ? `scene: ${kind}${kind === m.kind ? "" : ` (expected ${m.kind})`}` : `no scene, but ${drawingIn(m.html) ?? "words only"}`;
      console.log(`\n${m.id}${asked.length > BRIEFS.length ? ` ${m.run}` : ""}: ${how}${m.failed ? `: ${m.failed}` : `, ${(m.ms / 1000).toFixed(1)} s, ${m.tokens} tokens`}`);
      for (const i of m.first) console.log(`   first try: ${i}`);
      for (const i of m.left) console.log(`   still after the repair: ${i}`);
      if (!m.html) continue;
      const file = path.join(out, `${m.id}-${m.run}`);
      writeFileSync(`${file}.html`, m.html);
      const { page, context } = await openPage(browser, { served: { "/": { body: buildSrcdoc({ html: m.html, title: m.title, tokens: DEFAULT_TOKENS }, { token: "scenes", origin: FAKE_ORIGIN, source: "generated", interactive: true }), contentType: "text/html; charset=utf-8" } } });
      await page.goto(FAKE_ORIGIN);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${file}-0.png` });
      const steps = await page.locator(".scene-steps > li").count();
      for (let i = 0; i < steps; i++) { await page.locator(".scene-steps > li").nth(i).click(); await page.waitForTimeout(1300); await page.screenshot({ path: `${file}-${i + 1}.png` }); }
      await context.close();
    }
  });
  const scenes = made.filter((m) => m.html && drawingIn(m.html) === "scene");
  console.log(`\nOf ${made.length} drawings, ${scenes.length} are scenes. Right at the first try: ${made.filter((m) => m.html && !m.first.length).length}. Right after one repair: ${made.filter((m) => m.first.length && !m.left.length).length}. Still broken: ${made.filter((m) => m.left.length).length}. ${((performance.now() - t0) / 1000).toFixed(0)} s in all.`);
  console.log(`Pictures: ${path.resolve(out)}. Look at each one: does it show what its title says, and does every line fit what is drawn?`);
  process.exit(0);
}
void main();
