// Planning a course map: what the student asked for -> a brief -> material -> units. The model's replies are parsed and
// checked here, and a reply that doesn't hold is asked for once more with what was wrong with it.
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { copy } from "../copy";
import type { Help } from "../danger";
import { courses, db, first, maps } from "../db";
import { callModel } from "../fireworks";
import { docPlanSystem, docPlanUser } from "../prompts/documents";
import { BRIEF_SYSTEM, briefUser, MAP_TEMPLATES, planSystem, planUser } from "../prompts/maps";
import { helpIn } from "./help";
import { settlePlan } from "./plan-check";
import type { Article, MapBrief, Section } from "./records";
import { documentOf } from "./source";
import { createMap, setCourseTitle, setMap, type MapRow } from "./store";

/** Says what went wrong in words the student can read (lib/copy.ts), and what for the log. */
export class MapError extends Error {
  constructor(readonly student: string, detail: string) {
    super(detail);
  }
}

const json = (text: string) => JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));

/**
 * One model call whose reply must be JSON that passes `check`. `check` returns the reply's problems, if any. The call
 * is made once more with them; a second bad reply throws.
 */
export async function askJson<T>(opts: { system: string; user: string; schema: z.ZodType<T>; check?: (value: T) => string[]; affinityKey: string; nodeKey: string; signal?: AbortSignal }): Promise<T> {
  let user = opts.user;
  let problems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const { text, record } = await callModel({
      role: "map_plan", system: opts.system, user, affinityKey: opts.affinityKey, nodeKey: opts.nodeKey, signal: opts.signal,
      schema: z.toJSONSchema(opts.schema) as Record<string, unknown>,
    });
    let value: T | null = null;
    try {
      const parsed = opts.schema.safeParse(json(text));
      if (parsed.success) value = parsed.data;
      else problems = parsed.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "the reply"}: ${i.message}`);
    } catch {
      problems = [record.status === "truncated" ? "The reply ran out of room before the JSON was complete. Write less." : "The reply wasn't JSON in the required form."];
    }
    if (value !== null) {
      problems = opts.check?.(value) ?? [];
      if (!problems.length) return value;
    }
    user = `${opts.user}\n\nYour last reply had these problems. Reply again with the whole JSON object, with them fixed:\n${problems.map((p) => `- ${p}`).join("\n")}`;
  }
  throw new MapError(copy.maps.error.planFailed, `the reply didn't hold after a second try: ${problems.join("; ")}`);
}

/* ---------- the brief ---------- */

const briefSchema = z.object({
  teachable: z.boolean(),
  /** What they typed is about somebody in danger, most likely themselves. */
  danger: z.boolean().default(false),
  title: z.string(),
  audience: z.string(),
  language: z.string(),
  searches: z.array(z.string()),
});

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

export function checkBrief(b: z.infer<typeof briefSchema>): string[] {
  if (!b.teachable || b.danger) return [];
  const out: string[] = [];
  if (!clean(b.title) || clean(b.title).length > 80) out.push("title: write a title of up to 60 characters.");
  if (!/^[a-z]{2,3}(-[a-z]+)?$/i.test(clean(b.language))) out.push("language: a two-letter code, such as \"en\".");
  if (!b.searches.some((s) => clean(s))) out.push("searches: write at least one search.");
  return out;
}

/* ---------- somebody in danger ---------- */

/** Ends the plan of a course whose brief is marked with `danger`. */
export const inDanger = (language: string) => new MapError(helpIn(language).words, "somebody may be in danger");

/**
 * They read where help is, and no course is planned: the brief is marked, which is how everybody knows. What they typed goes: it
 * is the title of the course's page and of its card among their courses, where anybody who uses the same computer would read it.
 * A course of the library keeps its own.
 */
async function pointToHelp(language: string, topic: string, courseId: string): Promise<never> {
  const help = helpIn(language);
  await db.transaction(async (tx) => {
    await tx.update(maps).set({ brief: { title: help.title, audience: "", language, searches: [], danger: true } }).where(eq(maps.courseId, courseId));
    const theirs = await tx.update(maps).set({ topic: help.title }).where(and(eq(maps.courseId, courseId), eq(maps.topic, topic), isNull(maps.catalog))).returning({ id: maps.courseId });
    if (theirs.length) await tx.update(courses).set({ title: help.title }).where(eq(courses.id, courseId));
  });
  throw inDanger(language);
}

/**
 * The same page, at once, for a sentence that says it clearly (../danger.ts): no call is made, and what they typed is written
 * down nowhere. `course`: one that couldn't be planned, and that they wanted planned from these words. Otherwise it's the page they
 * have already, or a new one: it's free, so one is enough. Its id comes back.
 */
export async function openHelp({ language, title, words }: Help, owner: string, course?: Pick<MapRow, "courseId" | "topic">): Promise<string> {
  const there = course ?? await first(db.select({ courseId: maps.courseId }).from(maps).where(and(eq(maps.owner, owner), eq(maps.error, words))).limit(1));
  const id = there?.courseId ?? await createMap({ topic: title, title, owner, catalog: null });
  await setMap(id, { topic: title, status: "failed", error: words, brief: { title, audience: "", language, searches: [], danger: true } });
  if (course) await setCourseTitle(id, title, course.topic);
  return id;
}

/** null: what was typed isn't something a course can teach. `affinityKey`: "<course id>:map". */
export async function readBrief(topic: string, affinityKey: string, signal?: AbortSignal): Promise<MapBrief | null> {
  const courseId = affinityKey.split(":")[0];
  const b = await askJson({ system: BRIEF_SYSTEM, user: briefUser(topic), schema: briefSchema, check: checkBrief, affinityKey, nodeKey: "brief", signal });
  if (b.danger) return pointToHelp(clean(b.language).toLowerCase(), topic, courseId);
  if (!b.teachable) return null;
  return {
    title: clean(b.title).slice(0, 80), audience: clean(b.audience).slice(0, 120) || "adults new to the topic", language: clean(b.language).toLowerCase(),
    searches: [...new Set(b.searches.map(clean).filter(Boolean))].slice(0, 3).map((s) => s.slice(0, 120)),
  };
}

/* ---------- the plan ---------- */

export const MIN_UNITS = 2;
export const MAX_UNITS = 8;
/** Characters of the student's own material one unit covers: about two pages of dense notes, ten minutes with the companion. */
export const CHARS_PER_UNIT = 5_000;
/**
 * How many units the student's own material makes, from its whole length before it was cut to fit. Left to the model, a
 * paragraph became five units (Dec 20), and each unit after the first opens a day later.
 */
export const unitsFor = (chars: number) => Math.min(MAX_UNITS, Math.max(MIN_UNITS, Math.round(chars / CHARS_PER_UNIT)));
export const MIN_SECTIONS = 2;
export const MAX_SECTIONS = 6;

const planSchema = z.object({
  units: z.array(z.object({
    title: z.string(),
    about: z.string(),
    sections: z.array(z.object({ title: z.string(), point: z.string(), template: z.string() })),
  })),
  used: z.array(z.number()),
});
export type RawPlan = z.infer<typeof planSchema>;

export interface PlannedUnit {
  title: string;
  about: string;
  sections: Section[];
}
export interface Plan {
  units: PlannedUnit[];
  /** The articles it was planned from, in the order found. */
  used: Article[];
}

const key = (s: string) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const words = (s: string) => clean(s).split(" ").filter(Boolean).length;

/** What is wrong with a plan, for the model to fix. `firstUnit`: the titles unit 1 must have. */
export function checkPlan(p: RawPlan, articles: number, firstUnit: string[] | null = null): string[] {
  const out: string[] = [];
  if (p.units.length < MIN_UNITS || p.units.length > MAX_UNITS) out.push(`units: plan 3 to ${MAX_UNITS} units, not ${p.units.length}.`);
  const seen = new Map<string, string>();
  p.units.forEach((u, i) => {
    const where = `units[${i}]`;
    if (!clean(u.title) || clean(u.title).length > 70) out.push(`${where}.title: up to 50 characters.`);
    if (!clean(u.about) || words(u.about) > 50) out.push(`${where}.about: one or two sentences, up to 35 words.`);
    if (u.sections.length < MIN_SECTIONS || u.sections.length > MAX_SECTIONS) out.push(`${where}.sections: 3 to ${MAX_SECTIONS} slides, not ${u.sections.length}.`);
    u.sections.forEach((s, j) => {
      const at = `${where}.sections[${j}]`;
      if (!clean(s.title) || clean(s.title).length > 90) out.push(`${at}.title: up to 60 characters.`);
      else if (seen.has(key(s.title))) out.push(`${at}.title: "${clean(s.title)}" is already the title of ${seen.get(key(s.title))}. Each title is different.`);
      else seen.set(key(s.title), at);
      if (!clean(s.point) || words(s.point) > 60) out.push(`${at}.point: up to 40 words.`);
      if (!(MAP_TEMPLATES as readonly string[]).includes(s.template)) out.push(`${at}.template: one of ${MAP_TEMPLATES.join(", ")}.`);
      if (s.template === "check_question" && j !== u.sections.length - 1) out.push(`${at}.template: a check_question can only be the last slide of a unit.`);
    });
  });
  if (firstUnit && p.units[0]) {
    const got = p.units[0].sections.map((s) => key(s.title));
    if (got.length !== firstUnit.length || firstUnit.some((t, i) => key(t) !== got[i])) out.push(`units[0].sections: their titles must be exactly these, in this order: ${firstUnit.map((t) => `"${t}"`).join(", ")}.`);
  }
  for (const n of p.used) if (!Number.isInteger(n) || n < 1 || n > articles) out.push(`used: ${n} isn't the number of an article. They go from 1 to ${articles}.`);
  return out;
}

export function toPlan(p: RawPlan, articles: Article[]): Plan {
  return {
    units: p.units.slice(0, MAX_UNITS).map((u) => ({
      title: clean(u.title), about: clean(u.about),
      sections: u.sections.slice(0, MAX_SECTIONS).map((s) => ({ title: clean(s.title), point: clean(s.point), template: s.template as Section["template"] })),
    })),
    used: articles.filter((_, i) => p.used.includes(i + 1)),
  };
}

/**
 * `learning`: how the student likes to learn, when the course is theirs alone (courseLearning in lib/prefs.ts). `courseId`:
 * for the record of its check. The plan that comes back has been held against its articles (./plan-check.ts).
 */
export async function makePlan(opts: { topic: string; brief: MapBrief; articles: Article[]; firstUnit: string[] | null; affinityKey: string; courseId?: string; learning?: string; signal?: AbortSignal }): Promise<Plan> {
  // A course from the student's own material is planned from it (lib/prompts/documents.ts).
  const doc = documentOf(opts.articles);
  const raw = await askJson({
    system: doc ? docPlanSystem(opts.learning) : planSystem(opts.learning),
    user: doc ? docPlanUser(opts.brief, doc, unitsFor(doc.document.chars)) : planUser(opts.topic, opts.brief, opts.articles, opts.firstUnit), schema: planSchema,
    check: (p) => checkPlan(p, opts.articles.length, opts.firstUnit), affinityKey: opts.affinityKey, nodeKey: "plan", signal: opts.signal,
  });
  // What it was planned from is what it's held against; an article about something else has nothing to say here.
  const used = opts.articles.filter((_, i) => raw.used.includes(i + 1));
  const { plan } = await settlePlan({ ...raw, used: [] }, { ...opts, articles: used.length ? used : opts.articles });
  return toPlan({ ...plan, used: raw.used }, opts.articles);
}
