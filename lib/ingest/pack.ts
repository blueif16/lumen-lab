// The Course Context Pack. Its Markdown sits at the start of every prompt, so the same JSON must always give the same
// bytes, and a new slide may only change what comes after the last slide record.
import { and, eq } from "drizzle-orm";
import { courses, db, packs } from "../db";
import { GENERATION_RULES_MD } from "../prompts/generation-rules";
import { SLIDE_TEMPLATES_MD } from "../slide-kit/templates";
import { DEFAULT_TOKENS, type CourseSummary, type Digest, type Pack, type PackJson, type StyleTokens } from "../types";
import { shorten } from "./digest";
import { letterWidth } from "../prompts/letter-width";
import { deriveTokens, STYLE_SLIDES, type StyleSample } from "./style";

/** Close enough for a budget: a Chinese, Japanese or Korean character costs far more than a Latin letter. */
export function estimateTokens(text: string): number {
  const wide = text.match(/[⺀-鿿가-힯豈-﫿＀-￯]/g)?.length ?? 0;
  return Math.ceil(wide * 0.7 + (text.length - wide) / 4);
}

/* ---------- length ---------- */

/**
 * The records get about 20,000 of the pack's 25,000 tokens. As a course grows, later slides keep less of their text, then
 * none, then only a title and a summary. What a record gets depends on the records BEFORE it and on nothing else, so it
 * never changes when slides are added. The full text stays in the database either way.
 */
const STEPS: { until: number; text: number; digest: "full" | "short" | "title" }[] = [
  { until: 10_000, text: 800, digest: "full" },
  { until: 15_000, text: 250, digest: "full" },
  { until: 18_000, text: 0, digest: "full" },
  { until: 20_000, text: 0, digest: "short" },
  { until: Infinity, text: 0, digest: "title" },
];

/** Cuts whole lines from the end until the text fits. A single endless line is cut at a word. */
function fit(text: string, max: number): string {
  if (!text || estimateTokens(text) <= max) return text;
  if (max <= 0) return "";
  const kept: string[] = [];
  let used = 0;
  for (const line of text.split("\n")) {
    used += estimateTokens(line + "\n");
    if (used > max) break;
    kept.push(line);
  }
  if (kept.length) return kept.join("\n");
  let cut = text.split("\n")[0];
  while (cut && estimateTokens(cut) > max) cut = shorten(cut, Math.floor([...cut].length * 0.8));
  return cut;
}

/* ---------- rendering ---------- */

const line = (s: string) => s.replace(/\s+/g, " ").trim();
const list = (items: string[]) => items.map((i) => `- ${line(i)}`).join("\n");
/** Slide text sits in a fence, so a slide that happens to contain Markdown can't look like part of the pack. */
const fenced = (text: string) => `~~~\n${text.replace(/~{3,}/g, "~~")}\n~~~`;

/** The sizes of text in a drawing, from public/slide-frame/slide.css. */
const LABEL = { normal: 26, small: 21, big: 36 };
const LETTERS = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32];

/**
 * How wide a box has to be for its label. Listed by the number of letters, because that's what the model has in hand: it
 * counts them well, but when it had to find the count in a list of widths it often took a row too narrow.
 */
function labelWidths(s: StyleTokens): string {
  const letter = letterWidth(s);
  const box = (letters: number, size: number) => Math.ceil((letters * letter * size + 32) / 10) * 10;
  const rows = LETTERS.map((n) => `${n} letters ${[LABEL.normal, LABEL.small, LABEL.big].map((size) => box(n, size)).join(" / ")}`);
  return `- Width a label needs in a drawing, in this font, normal / \`small\` / \`big\`: ${rows.join("; ")}. For a number in between, take the next row. A Chinese, Japanese or Korean character counts as two letters.`;
}

export function renderStyle(s: StyleTokens): string {
  return `## Style guide

How the teacher's slides look and sound. The stylesheet already applies the colours, fonts and sizes.

- Background ${s.colors.bg}, surface ${s.colors.surface}, border ${s.colors.border}
- Text ${s.colors.text}, quieter text ${s.colors.muted}
- Primary ${s.colors.primary}, accent ${s.colors.accent}
- Fonts: headings ${s.fonts.heading}; body ${s.fonts.body}; code ${s.fonts.mono}
- Sizes on the 1920×1080 canvas: title ${s.type.title}px, heading ${s.type.heading}px, body ${s.type.body}px, small ${s.type.small}px
- Spacing: margin ${s.spacing.margin}px, gap ${s.spacing.gap}px, corner radius ${s.spacing.radius}px
${labelWidths(s)}
- Tone: ${line(s.tone)}
`;
}

export function renderRecord({ order, digest: d, text }: PackJson["records"][number]): string {
  const parts = [`### Slide ${order}: ${line(d.title)}`];
  if (d.summary) parts.push(line(d.summary));
  if (d.keyPoints.length) parts.push(`Key points:\n${list(d.keyPoints)}`);
  const facts = [d.concepts.length ? `Concepts: ${d.concepts.map(line).join("; ")}` : "", d.prerequisites.length ? `Builds on: ${d.prerequisites.map(line).join("; ")}` : ""].filter(Boolean);
  if (facts.length) parts.push(facts.join("\n"));
  if (d.likelyConfusions.length) parts.push(`Easily confused:\n${list(d.likelyConfusions)}`);
  if (text) parts.push(`Text on the slide:\n${fenced(text)}`);
  return `${parts.join("\n\n")}\n`;
}

export function renderSummary(s: CourseSummary): string {
  const parts = ["## Course summary"];
  if (s.goal) parts.push(`Goal: ${line(s.goal)}`);
  if (s.conceptMap) parts.push(`Concept map:\n${s.conceptMap}`);
  if (s.misconceptions.length) parts.push(`Common misconceptions:\n${list(s.misconceptions)}`);
  return `${parts.join("\n\n")}\n`;
}

export function renderPack(p: PackJson): string {
  return [
    `Course: ${line(p.courseTitle)}\n`,
    renderStyle(p.style),
    `## Slide templates\n\n${p.templates.trim()}\n`,
    `## Generation rules\n\n${p.rules.trim()}\n`,
    "## Slide records\n",
    ...p.records.map(renderRecord),
    renderSummary(p.summary),
  ].join("\n");
}

/* ---------- building ---------- */

export interface PackSlide {
  order: number;
  digest: Digest;
  text: string;
}

/** Adds slides after the ones a pack already has. Existing records are kept exactly as they are. */
export function extendRecords(have: PackJson["records"], slides: PackSlide[]): PackJson["records"] {
  const last = have.at(-1)?.order ?? 0;
  const records = [...have];
  let used = records.reduce((n, r) => n + estimateTokens(renderRecord(r)), 0);
  for (const s of [...slides].sort((a, b) => a.order - b.order)) {
    if (s.order <= last) continue;
    const step = STEPS.find((x) => used < x.until)!;
    const text = fit(s.text, step.text);
    const none = { concepts: [], prerequisites: [], likelyConfusions: [], keyPoints: [] };
    const digest = step.digest === "full" ? s.digest : step.digest === "short" ? { ...s.digest, ...none } : { ...s.digest, ...none, summary: "" };
    if (text !== s.text || digest !== s.digest)
      console.warn(`[pack] slide ${s.order}: kept ${text.length} of ${s.text.length} characters of text${digest === s.digest ? "" : ` and a ${step.digest} digest`}, to stay within the budget`);
    const record = { order: s.order, digest, text: text !== s.text && text ? `${text}\n[…]` : text };
    records.push(record);
    used += estimateTokens(renderRecord(record));
  }
  return records;
}

/** The style guide follows the first slides and then stays as it is. */
export function nextStyle(prev: PackJson | null, samples: StyleSample[], tone: string | null): Pick<PackJson, "style" | "styleFrozen"> {
  if (prev?.styleFrozen) return { style: prev.style, styleFrozen: true };
  const first = samples.slice(0, STYLE_SLIDES);
  return { style: deriveTokens(first, tone ?? prev?.style.tone ?? DEFAULT_TOKENS.tone), styleFrozen: first.length >= STYLE_SLIDES };
}

/** Always today's templates and rules: the frame's stylesheet belongs to them, and an old copy would describe classes that are gone. */
export const assemblePack = (p: Omit<PackJson, "templates" | "rules">): PackJson => ({
  courseTitle: p.courseTitle, style: p.style, styleFrozen: p.styleFrozen, templates: SLIDE_TEMPLATES_MD, rules: GENERATION_RULES_MD, records: p.records, summary: p.summary,
});

/* ---------- storage ---------- */

export function getPack(courseId: string, version?: number): Pack | null {
  const v = version ?? db.select({ v: courses.latestPackVersion }).from(courses).where(eq(courses.id, courseId)).get()?.v;
  if (!v) return null;
  return db.select().from(packs).where(and(eq(packs.courseId, courseId), eq(packs.version, v))).get() ?? null;
}

/** Saves a new version and makes it the course's latest. Older versions stay for the sessions that use them. */
export function savePack(courseId: string, json: PackJson): Pack {
  const markdown = renderPack(json);
  const tokenEstimate = estimateTokens(markdown);
  return db.transaction((tx) => {
    const version = (tx.select({ v: courses.latestPackVersion }).from(courses).where(eq(courses.id, courseId)).get()?.v ?? 0) + 1;
    const pack: Pack = { courseId, version, json, markdown, tokenEstimate };
    tx.insert(packs).values(pack).run();
    tx.update(courses).set({ latestPackVersion: version }).where(eq(courses.id, courseId)).run();
    return pack;
  });
}
