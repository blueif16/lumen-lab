// Holds a finished plan against the articles it was made from (docs/design/checks.md). Titles go onto slides word for word
// and points are what the slides are written from, so a false one is taught as a fact: two of the courses made so far
// have one. What is false is written again and looked at once more; what is still false then isn't taught.
import { z } from "zod";
import { askCheck, noCost, type Cost } from "../agents/check";
import { saveCheck } from "../agents/checks-store";
import { CHECK_PLAN_SYSTEM, checkPlanUser } from "../prompts/check";
import { checkPlan, MIN_SECTIONS, type RawPlan } from "./plan";
import type { Article } from "./records";

type Part = "title" | "point" | "about";
const found = z.object({
  wrong: z.array(z.object({ at: z.string(), part: z.enum(["title", "point", "about"]), says: z.string(), quote: z.string(), why: z.string(), instead: z.string() })),
});
export type PlanFinding = z.infer<typeof found>["wrong"][number];

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const letters = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The numbers in a text, however their thousands and decimals are written. */
const numbers = (s: string) => (s.normalize("NFKC").match(/\d[\d.,'’\u00a0\u202f]*/gu) ?? []).map((n) => n.replace(/\D/g, "")).filter((n) => n.length > 1);
/** Numbers of a line that stand in no article, for the check to look at: only code sees every one of them. */
export function strangeNumbers(line: string, articles: Pick<Article, "text">[]): string[] {
  const known = new Set(articles.flatMap((a) => numbers(a.text)));
  return [...new Set(numbers(line))].filter((n) => !known.has(n));
}

/** The plan as numbered lines. `only`: just these ("2.3 title"), for a second look at what was changed. */
export function planLines(p: RawPlan, articles: Pick<Article, "text">[], only?: Set<string>): string {
  const out: string[] = [];
  const line = (at: string, part: Part, words: string) => {
    if (only && !only.has(`${at} ${part}`)) return;
    const strange = strangeNumbers(words, articles);
    out.push(`${at} ${part}: ${clean(words)}${strange.length ? ` (in no article: ${strange.join(", ")})` : ""}`);
  };
  p.units.forEach((u, i) => {
    line(`${i + 1}`, "title", u.title);
    line(`${i + 1}`, "about", u.about);
    u.sections.forEach((s, j) => {
      line(`${i + 1}.${j + 1}`, "title", s.title);
      line(`${i + 1}.${j + 1}`, "point", s.point);
    });
  });
  return out.join("\n");
}

/** The findings that can be used: they name a line of the plan, and a sentence they quote really is in an article. */
export function usable(all: PlanFinding[], p: RawPlan, articles: Pick<Article, "text">[]): PlanFinding[] {
  const text = letters(articles.map((a) => a.text).join(" "));
  return all.filter((f) => read(p, f) !== undefined && (!letters(f.quote) || text.includes(letters(f.quote))));
}

const place = (f: { at: string }) => f.at.split(".").map((n) => Number(n) - 1);
function read(p: RawPlan, f: { at: string; part: Part }): string | undefined {
  const [i, j] = place(f);
  if (j === undefined) return f.part === "point" ? undefined : p.units[i]?.[f.part];
  return f.part === "about" ? undefined : p.units[i]?.sections[j]?.[f.part];
}
/** The plan with one line written again. */
function put(p: RawPlan, f: PlanFinding): RawPlan {
  const [i, j] = place(f);
  return {
    ...p,
    units: p.units.map((u, k) => (k !== i ? u : j === undefined ? { ...u, [f.part]: clean(f.instead) } : { ...u, sections: u.sections.map((s, l) => (l === j ? { ...s, [f.part]: clean(f.instead) } : s)) })),
  };
}

/**
 * How long the whole check may take. It takes about 10 s; a call that hangs may take 45 s and is tried again, and the step
 * of the workflow it's part of ends after 300 s, with the plan in it.
 */
const CHECK_MS = 60_000;

export interface CheckedPlan {
  plan: RawPlan;
  verdict: "holds" | "wrong" | "unchecked";
  outcome: "kept" | "fixed" | "left_out" | "noted";
  found: PlanFinding[];
  cost: Cost;
}

/**
 * Checks a plan and puts it right. Never throws: a plan that couldn't be checked stays as it is. `firstUnit`: the titles
 * unit 1 must have, which come from our own list of courses and aren't the plan's to change.
 */
export async function settlePlan(p: RawPlan, o: { articles: Article[]; firstUnit: string[] | null; affinityKey: string; courseId?: string; signal?: AbortSignal; withinMs?: number }): Promise<CheckedPlan> {
  const cost = noCost();
  const late = AbortSignal.timeout(o.withinMs ?? CHECK_MS);
  const signal = o.signal ? AbortSignal.any([o.signal, late]) : late;
  const ask = async (plan: RawPlan, only?: Set<string>) => usable((await askCheck(
    { system: CHECK_PLAN_SYSTEM, affinityKey: `${o.affinityKey}:check`, signal },
    { name: "plan", role: "map_plan", schema: found, cost, user: checkPlanUser(planLines(plan, o.articles, only), o.articles) },
  )).wrong, plan, o.articles);
  const id = (f: PlanFinding) => `${f.at} ${f.part}`;
  const fixed = (f: PlanFinding) => o.firstUnit !== null && f.part === "title" && place(f)[0] === 0 && place(f)[1] !== undefined;
  /** Each correction on its own, so that one that doesn't fit doesn't take the others with it. */
  const correct = (plan: RawPlan, all: PlanFinding[]) => all.filter((f) => !fixed(f)).reduce((now, f) => {
    const next = put(now, f);
    return checkPlan(next, o.articles.length, o.firstUnit).length ? now : next;
  }, plan);

  let first: PlanFinding[] = [];
  let plan = p;
  const done = async (verdict: CheckedPlan["verdict"], outcome: CheckedPlan["outcome"], reason = ""): Promise<CheckedPlan> => {
    await saveCheck({
      kind: "plan", courseId: o.courseId ?? null, about: `plan of ${p.units.length} units`, verdict, outcome,
      found: reason || first.map((f) => `${id(f)}: ${f.why}`).join("\n"), before: first.length ? first.map((f) => `${id(f)}: ${read(p, f)}`).join("\n") : null,
    }, cost);
    return { plan, verdict, outcome, found: first, cost };
  };
  try {
    first = await ask(p);
    if (!first.length) return await done("holds", "kept");
    plan = correct(p, first);
    const open = first.filter((f) => !fixed(f));
    if (!open.length) return await done("wrong", "noted");
  } catch (e) {
    if (!o.signal?.aborted) console.error("the check of a plan:", (e as Error).message);
    return done("unchecked", "kept", (e as Error).message);
  }
  // What was written again, and what couldn't be because it broke a rule of the plan.
  const changed = new Set(first.filter((f) => !fixed(f)).map(id));
  let still: PlanFinding[] = [];
  try {
    still = (await ask(plan, changed)).filter((f) => changed.has(id(f)));
  } catch (e) {
    if (!o.signal?.aborted) console.error("the second check of a plan:", (e as Error).message);
  }
  for (const f of first) if (changed.has(id(f)) && read(plan, f) === read(p, f) && !still.some((s) => id(s) === id(f))) still.push(f);
  if (!still.length) return done("wrong", "fixed");

  // Twice false: a slide is left out while its unit keeps enough of them. Otherwise the latest wording stays.
  plan = correct(plan, still);
  let left = false;
  const drop = [...new Set(still.filter((f) => place(f)[1] !== undefined && !(o.firstUnit && place(f)[0] === 0)).map((f) => f.at))]
    .map((at) => place({ at })).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  for (const [i, j] of drop) {
    if (plan.units[i].sections.length <= MIN_SECTIONS) continue;
    plan = { ...plan, units: plan.units.map((u, k) => (k === i ? { ...u, sections: u.sections.filter((_, l) => l !== j) } : u)) };
    left = true;
  }
  // Without a slide to leave out, the wording that was found false twice is still there in its latest form.
  return done("wrong", left ? "left_out" : "noted");
}
