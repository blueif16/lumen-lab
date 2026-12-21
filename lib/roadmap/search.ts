// The search on the home page: what's close to what was typed, among the catalog and the courses in this app. Runs on
// every key press, so it is plain word matching with no model: word stems, typos, words still being typed, and subject
// names. Pure apart from `search`, which gathers what there is to find.
import { asc } from "drizzle-orm";
import { canSee, type OwnerId } from "../account/owner";
import { CATALOG, type Subject } from "../catalog";
import { courses, db, maps, mapUnits, slides } from "../db";
import { getPack } from "../ingest/pack";
import type { SearchHit, SearchResult } from "./types";

/* ---------- words ---------- */

/** Words that say nothing about the topic. */
const STOP = new Set(
  ("a an and are as at be but by can do does for from how i in into is it its me my of on or so than that the their them " +
    "then there these they this to was we what when where which who why will with you your " +
    "learn learning learns teach teaching taught about course courses class lesson lessons intro introduction basics basic " +
    "understand understanding explain explained want like please some all more most get know tell show us our " +
    "work works worked working make makes made use used happen happens mean means thing things stuff").split(" "),
);
/** Words that say who it's for or how hard: they count, but much less than the topic. */
const MODIFIERS = new Set(
  ("kid kids child children year years old age aged beginner beginners adult adults student students school schools " +
    "university college grade grades level easy simple quick fun first young parent parents teen teens teenager teenagers").split(" "),
);
/** Other names of each subject. */
const SUBJECT_WORDS: Record<Subject, string[]> = {
  maths: ["maths", "math", "mathematics", "arithmetic", "algebra", "geometry", "calculus", "statistics", "probability", "number", "numbers"],
  science: ["science", "sciences", "physics", "chemistry", "biology", "earth", "astronomy", "nature", "climate"],
  computing: ["computing", "computer", "computers", "programming", "coding", "code", "software", "ai", "algorithm", "algorithms"],
  languages: ["languages", "language", "grammar", "vocabulary", "spanish", "chinese", "french", "german", "english", "japanese", "italian"],
  history: ["history", "historical", "ancient", "war", "wars", "empire", "revolution"],
};

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase();

/** A light English stemmer: enough that "fractions", "fraction" and "fractional" meet. Other scripts are left alone. */
export function stem(word: string): string {
  let w = word;
  if (!/^[a-z]+$/.test(w) || w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (/(ss|us|is)$/.test(w)) { /* glass, virus, analysis */ }
  else if (/(xes|ches|shes|sses)$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s")) w = w.slice(0, -1);
  for (const [end, keep] of [["ational", "ate"], ["ization", "ize"], ["ations", "ate"], ["ation", "ate"], ["ically", "ic"], ["ality", "al"], ["ivity", "ive"], ["fulness", "ful"], ["ness", ""], ["ments", ""], ["ment", ""], ["ingly", ""], ["edly", ""], ["ing", ""], ["ed", ""], ["ly", ""]] as const) {
    if (w.endsWith(end) && w.length - end.length + keep.length >= 4) { w = w.slice(0, -end.length) + keep; break; }
  }
  // The same word with or without its last letters: "recursion" and "recursive", "derivative" and "derivation".
  for (const end of ["ion", "ive", "ate", "ity", "al", "ic", "e", "y"]) {
    if (w.endsWith(end) && w.length - end.length >= 4) { w = w.slice(0, -end.length); break; }
  }
  return w;
}

export interface Word {
  /** As written, folded to lower case without accents. */
  raw: string;
  stem: string;
}

export function words(text: string): Word[] {
  return (fold(text).match(/[\p{L}\p{N}]+/gu) ?? []).map((raw) => ({ raw, stem: stem(raw) }));
}

/** Optimal string alignment distance, capped: more than `max` returns max + 1. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      best = Math.min(best, d[i][j]);
    }
    if (best > max) return max + 1;
  }
  return Math.min(d[a.length][b.length], max + 1);
}

const trigrams = (w: string) => {
  const padded = `  ${w} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  return out;
};
function dice(a: string, b: string): number {
  const [x, y] = [trigrams(a), trigrams(b)];
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  return (2 * shared) / (x.size + y.size);
}

/**
 * How well one typed word matches one word of a document, 0..1. `last`: the word the student is still typing, so the
 * beginning of a longer word counts nearly as much as the word.
 */
export function similarity(q: Word, d: Word, last = false): number {
  if (q.raw === d.raw || q.stem === d.stem) return 1;
  if (q.raw.length >= 3 && d.raw.startsWith(q.raw)) return last ? 0.9 : 0.75;
  if (d.raw.length >= 4 && q.raw.startsWith(d.raw)) return 0.8;
  const len = Math.min(q.raw.length, d.raw.length);
  if (len >= 5) {
    const most = len >= 8 ? 2 : 1;
    const typos = editDistance(q.raw, d.raw, most);
    if (typos <= most) return typos === 1 ? 0.85 : 0.75;
    const near = dice(q.raw, d.raw);
    if (near >= 0.55) return near * 0.8;
  }
  return 0;
}

/* ---------- documents ---------- */

export interface Doc {
  hit: Omit<SearchHit, "score">;
  title: string;
  /** Slide titles, sections, topics. */
  parts: string[];
  /** What it covers and who it's for. */
  about: string;
  subject: Subject | null;
  /** Whose it is (courses.owner_id). null: everyone's, like the catalog and the install's courses from before accounts. */
  owner: string | null;
}

const WEIGHT = { title: 1, parts: 0.85, subject: 0.8, about: 0.6 };
/** A good match: the page leads with it, and not with making a course map. */
export const CLOSE = 0.6;
/** Less than this isn't shown at all. */
const SHOWN = 0.3;
const MAX_HITS = 8;

interface Indexed { doc: Doc; title: Word[]; parts: Word[]; about: Word[]; subject: Word[]; whole: string }

const meaningful = (ws: Word[]) => ws.filter((w) => !STOP.has(w.raw));
function index(doc: Doc): Indexed {
  return {
    doc,
    title: meaningful(words(doc.title)),
    parts: meaningful(words(doc.parts.join(" "))),
    about: meaningful(words(doc.about)),
    subject: doc.subject ? SUBJECT_WORDS[doc.subject].map((raw) => ({ raw, stem: stem(raw) })) : [],
    whole: words(doc.title).map((w) => w.raw).join(" "),
  };
}

const best = (q: Word, ws: Word[], last: boolean) => ws.reduce((m, d) => Math.max(m, similarity(q, d, last)), 0);

/** 0..1: each typed word weighed by how much it says about the topic, times how well the document matches it. */
export function score(query: string, doc: Indexed | Doc): number {
  const it = "whole" in doc ? doc : index(doc);
  const all = words(query);
  const typed = meaningful(all);
  if (!typed.length) return 0;
  // The last word is still being typed unless a space or a full stop follows it.
  const lastRaw = /[\p{L}\p{N}]$/u.test(query) ? all.at(-1)?.raw : undefined;
  let got = 0, out = 0;
  for (const q of typed) {
    const last = q.raw === lastRaw;
    const weight = MODIFIERS.has(q.raw) ? 0.3 : 1;
    const match = Math.max(
      WEIGHT.title * best(q, it.title, last), WEIGHT.parts * best(q, it.parts, last),
      WEIGHT.subject * best(q, it.subject, last), WEIGHT.about * best(q, it.about, last),
    );
    got += weight * match;
    out += weight;
  }
  let s = got / out;
  // The words typed in the order of the title.
  const phrase = typed.map((w) => w.raw).join(" ");
  if (typed.length > 1 && it.whole.includes(phrase)) s = Math.min(1, s + 0.1);
  return Math.round(s * 1000) / 1000;
}

export function rank(query: string, docs: Doc[]): SearchResult {
  const q = query.trim().slice(0, 200);
  const hits = docs.map(index).map((d) => ({ ...d.doc.hit, score: score(q, d) }))
    .filter((h) => h.score >= SHOWN)
    .sort((a, b) => b.score - a.score || b.slides - a.slides || a.title.localeCompare(b.title))
    .slice(0, MAX_HITS);
  return { query: q, hits, close: hits.some((h) => h.score >= CLOSE) };
}

/* ---------- what there is to find ---------- */

async function gather(): Promise<Doc[]> {
  const rows = await db.select().from(courses);
  const titles = new Map<string, string[]>();
  for (const s of await db.select({ courseId: slides.courseId, title: slides.title }).from(slides).orderBy(asc(slides.order)))
    titles.set(s.courseId, [...(titles.get(s.courseId) ?? []), s.title]);
  const mapped = new Map((await db.select().from(maps)).map((m) => [m.courseId, m]));
  const units = new Map<string, (typeof mapUnits.$inferSelect)[]>();
  for (const u of await db.select().from(mapUnits).orderBy(asc(mapUnits.n))) units.set(u.courseId, [...(units.get(u.courseId) ?? []), u]);
  const plan = (courseId: string) => (units.get(courseId) ?? []).flatMap((u) => [u.title, ...u.sections.map((s) => s.title)]);
  const added = new Map(rows.filter((r) => r.catalog).map((r) => [r.catalog!, r.id]));

  const fromCatalog: Doc[] = CATALOG.map((e) => {
    const course = added.get(e.slug);
    const own = course ? titles.get(course) ?? [] : [];
    return {
      hit: { kind: "catalog", id: e.slug, title: e.title, about: e.about, subject: e.subject, slides: course ? own.length : e.files?.length ? e.topics.length : 0, href: `/explore/${e.slug}` },
      title: e.title, parts: [...e.topics, ...own, ...(course ? plan(course) : [])], about: `${e.about} ${e.audience}`, subject: e.subject, owner: null,
    };
  });
  // A course added from the catalog is found as its catalog entry.
  const fromCourses: Doc[] = [];
  for (const r of rows.filter((r) => !r.catalog && mapped.get(r.id)?.status !== "failed")) {
    const map = mapped.get(r.id);
    const own = titles.get(r.id) ?? [];
    const goal = r.latestPackVersion ? (await getPack(r.id))?.json.summary.goal ?? "" : "";
    const about = goal || units.get(r.id)?.[0]?.about || map?.topic || "";
    fromCourses.push({
      hit: { kind: "course", id: r.id, title: r.title, about, subject: null, slides: own.length, href: `/courses/${r.id}` },
      title: r.title, parts: [...own, ...plan(r.id)], about: `${about} ${map?.topic ?? ""} ${map?.brief?.audience ?? ""}`, subject: null, owner: r.ownerId,
    });
  }
  return [...fromCatalog, ...fromCourses];
}

// Gathering reads every course, and the student types several letters a second.
const KEEP_MS = 3_000;
let cached: { at: number; docs: Doc[] } | null = null;

/** Among the catalog and the courses `who` may see: their own, and everyone's (lib/account, canSee). */
export async function search(query: string, who: OwnerId = null): Promise<SearchResult> {
  if (!cached || Date.now() - cached.at > KEEP_MS) cached = { at: Date.now(), docs: await gather() };
  return rank(query, cached.docs.filter((d) => canSee(d.owner, who)));
}
