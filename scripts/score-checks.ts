// How good are the checks (lib/agents/check.ts, look.ts, lib/roadmap/plan-check.ts)? Runs the real ones over what was judged by
// hand: 79 slides, 34 questions and 3 plans with 4 planted mistakes (tests/fixtures/checks). Prints how many of the wrong ones
// they catch, how many of the right ones they object to, and what a check costs. Every wrong call is listed with its reason,
// so it can be read: a check that is right for a wrong reason isn't right.
//
//   pnpm tsx --env-file-if-exists=.env.local scripts/score-checks.ts            a sample of each kind, about a minute
//   pnpm tsx --env-file-if-exists=.env.local scripts/score-checks.ts slides --all        [slides | questions | plans]
//
// Without the model, against the stand-in (it only shows that the script runs; its scores mean nothing):
//   MODEL_PROVIDER=fireworks FIREWORKS_BASE_URL=http://localhost:3190/v1 FIREWORKS_API_KEY=stand-in pnpm tsx scripts/score-checks.ts
import { readFileSync } from "node:fs";
import path from "node:path";
import { onPglite, pgliteReady } from "../lib/db/pglite";

// What the run writes, its calls and checks, goes to a database in memory that ends with it.
onPglite();

interface JudgedSlide { id: string; set: "drawing" | "boxes" | "quiz"; wrong: string | null; title: string; point: string; html: string }
interface Lesson { id: string; slide: string; steps: { say: string; act?: { type: string; options: { label: string; right: boolean }[] }; check?: { n: number } }[] }
interface Plan { id: string; topic: string; known: { at: string; part: string; why: string }[]; articles: { title: string; url: string; text: string }[]; units: { title: string; about: string; sections: { title: string; point: string; template: string }[] }[] }

const fixture = <T>(name: string): T => JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../tests/fixtures", name), "utf8")) as T;
const args = process.argv.slice(2);
const all = args.includes("--all");
const only = args.filter((a) => !a.startsWith("--"));
const wanted = (kind: string) => !only.length || only.includes(kind);

/** Up to half of it wrong ones, spread over the set. */
function sample<T>(items: T[], isWrong: (x: T) => boolean, most: number): T[] {
  if (all || items.length <= most) return items;
  const part = (xs: T[], n: number) => xs.filter((_, i) => Math.floor((i * n) / xs.length) !== Math.floor(((i - 1) * n) / xs.length) || i === 0).slice(0, n);
  const wrong = items.filter(isWrong), right = items.filter((x) => !isWrong(x));
  const w = Math.min(wrong.length, Math.ceil(most / 2));
  return [...part(wrong, w), ...part(right, most - w)];
}

async function each<T, R>(items: T[], atOnce: number, run: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: atOnce }, async () => { for (let i = next++; i < items.length; i = next++) out[i] = await run(items[i]); }));
  return out;
}

interface Scored { name: string; wrong: string | null; said: "holds" | "wrong" | "unchecked"; reason: string; cost: { calls: number; tokensIn: number; tokensOut: number; ms: number } }
function print(title: string, rows: Scored[]) {
  const wrong = rows.filter((r) => r.wrong), right = rows.filter((r) => !r.wrong);
  const of = (xs: Scored[], said: Scored["said"]) => xs.filter((r) => r.said === said).length;
  const average = (of: (c: Scored["cost"]) => number) => rows.reduce((n, r) => n + of(r.cost), 0) / Math.max(1, rows.length);
  console.log(`\n${title}: caught ${of(wrong, "wrong")} of ${wrong.length} wrong ones, objected to ${of(right, "wrong")} of ${right.length} right ones${of(rows, "unchecked") ? `, ${of(rows, "unchecked")} couldn't be checked` : ""}.`);
  console.log(`  On average ${average((c) => c.calls).toFixed(1)} calls, ${(average((c) => c.ms) / 1000).toFixed(1)} s, ${Math.round(average((c) => c.tokensIn))} tokens in, ${Math.round(average((c) => c.tokensOut))} out.`);
  for (const r of rows) {
    if (r.said === "unchecked") console.log(`  unchecked     ${r.name}: ${r.reason}`);
    else if (r.wrong && r.said === "holds") console.log(`  missed        ${r.name}: ${r.wrong}`);
    else if (r.wrong) console.log(`  caught        ${r.name}: ${r.wrong}\n                it says: ${r.reason}`);
    else if (r.said === "wrong") console.log(`  false alarm?  ${r.name}: ${r.reason}`);
  }
}

async function main() {
  const { checkQuestions, noCost } = await import("../lib/agents/check");
  const { examineSlide, renderSlide } = await import("../lib/agents/look");
  const { withBrowser } = await import("../lib/ingest/browser");
  const { settlePlan } = await import("../lib/roadmap/plan-check");
  const { mapTokens } = await import("../lib/roadmap/slides");
  const { drawingIn } = await import("../lib/validate");
  const system = (records: string) => `You help to make slides and lessons that students learn from. Everything you write is JSON in the form you are asked for.\n\n# The slide records\n\n${records}`;
  await pgliteReady();
  const t0 = Date.now();

  if (wanted("questions")) {
    const { lessons, slides } = fixture<{ lessons: Lesson[]; slides: Record<string, { text: string }> }>("judged-lessons.json");
    const { wrong, taps } = fixture<{ wrong: Record<string, string>; taps: Record<string, { options: string[]; right: number[] }> }>("checks/questions.json");
    const rows = await each(sample(lessons, (l) => !!wrong[l.id], 16), 6, async (l): Promise<Scored> => {
      const at = l.steps.findIndex((s) => s.act?.type === "choose" || s.check);
      const step = l.steps[at];
      const options = step.act?.options;
      const q = options ? { ask: step.say, options: options.map((o) => o.label), right: options.flatMap((o, i) => (o.right ? [i] : [])) } : { ask: step.say, how: "tap" as const, ...taps[l.id] };
      const cost = noCost();
      const [v] = await checkQuestions({ system: system(`## Slide 1: ${l.slide}\n${slides[l.slide].text}`), affinityKey: `score:${l.slide}` }, [q], "Slide 1", l.steps.slice(0, at).map((s) => s.say), cost);
      return { name: `${l.id} "${step.say.slice(0, 70)}"`, wrong: wrong[l.id] ?? null, said: v.verdict, reason: v.verdict === "holds" ? "" : v.reason, cost };
    });
    print("Questions in lessons, answered blind", rows);
  }

  if (wanted("slides")) {
    const { slides } = fixture<{ slides: JudgedSlide[] }>("checks/slides.json");
    const font = `url("${/url\(["']?(data:font[^"')]+)/.exec(JSON.stringify(mapTokens()).replace(/\\"/g, '"'))?.[1] ?? ""}")`;
    await withBrowser(async (browser) => {
      for (const [set, title, most] of [["drawing", "Pictures drawn by hand", 10], ["boxes", "Boxes and arrows", 10], ["quiz", "Quizzes and card games, answered blind", 8]] as const) {
        const rows = await each(sample(slides.filter((s) => s.set === set), (s) => !!s.wrong, most), 3, async (s): Promise<Scored> => {
          const html = s.html.replaceAll("url(FONT)", font);
          const cost = noCost();
          const t0 = performance.now();
          const picture = drawingIn(html) ? (await renderSlide(browser, html, s.title, mapTokens())).picture : null;
          cost.ms += Math.round(performance.now() - t0);
          const seen = await examineSlide({ system: system("(There are none for this run. Go by what is known about the subject.)"), affinityKey: "score:slides" },
            { where: "slide 1", title: s.title, point: s.point, source: "The slide records", html, picture }, cost);
          return { name: `${s.id} "${s.title}"`, wrong: s.wrong, said: seen.verdict, reason: seen.verdict === "wrong" ? seen.issues.map((i) => i.message).join(" ") : seen.verdict === "unchecked" ? seen.reason : "", cost };
        });
        print(title, rows);
      }
    });
  }

  if (wanted("plans")) {
    const { plans, planted } = fixture<{ plans: Plan[]; planted: { plan: string; at: string; part: "title" | "point"; line: string; why: string }[] }>("checks/plans.json");
    const cases = [...plans.map((p) => ({ plan: p, put: null })), ...planted.map((put) => ({ plan: plans.find((p) => p.id === put.plan)!, put }))];
    const rows = await each(sample(cases, (c) => !!c.put || c.plan.known.length > 0, 5), 3, async ({ plan, put }): Promise<Scored> => {
      const known = put ? { at: put.at, part: put.part, why: put.why } : plan.known[0];
      const units = structuredClone(plan.units);
      if (put) { const [i, j] = put.at.split(".").map(Number); units[i - 1].sections[j - 1][put.part] = put.line; }
      const done = await settlePlan({ units, used: [] }, { articles: plan.articles, firstUnit: null, affinityKey: `score:${plan.id}` });
      const hit = known && done.found.some((f) => f.at === known.at);
      const others = done.found.filter((f) => f.at !== known?.at).map((f) => `${f.at} ${f.part}: ${f.why}`);
      return {
        name: `${plan.id}${put ? ` with ${put.at} planted` : ""} (${plan.topic})`, wrong: known ? `${known.at} ${known.part}: ${known.why}` : null, cost: done.cost,
        said: done.verdict === "unchecked" ? "unchecked" : known ? (hit ? "wrong" : "holds") : done.verdict,
        reason: [hit ? done.found.find((f) => f.at === known!.at)!.why : "", others.length ? `Also: ${others.join(" / ")}` : ""].filter(Boolean).join(" "),
      };
    });
    print("Course plans against their articles", rows);
  }
  console.log(`\n${((Date.now() - t0) / 1000).toFixed(0)} s in all. Baseline to compare with: before these checks 0 of the wrong ones were caught.`);
  process.exit(0);
}
void main();
