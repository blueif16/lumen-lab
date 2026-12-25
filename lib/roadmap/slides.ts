// A unit's slides: each one written by the model in the kit's templates, checked like every slide the app makes, then
// rendered in Chromium exactly as the app renders a slide it made (runtime.js fits it, places its boxes and arrows, draws
// its maths and measures the result). What the render finds goes to one repair. The slide is then looked at as a picture and
// held against its point and the articles before it is kept (lib/agents/look.ts). What is kept is the frame's own snapshot: a
// document without scripts that looks the same, which the import reads like any uploaded file.
import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright";
import { saveCheck } from "../agents/checks-store";
import { renderSlide, settleSlide, type AboutSlide, type Bench } from "../agents/look";
import { plainSlide, type SlideJob } from "../agents/slide-builder";
import { callModel } from "../fireworks";
import { repairUser } from "../prompts/build";
import { slideSystem, slideUser, type UnitContext } from "../prompts/maps";
import { storage } from "../storage";
import { DEFAULT_TOKENS, type FrameIssue, type StyleTokens } from "../types";
import { checkSlide } from "../validate";
import { keepPictures, pictureIssues, showPictures } from "./pictures";
import type { Section } from "./records";
import { documentOf } from "./source";

/**
 * How a course map's slides look: the app's own colours (app/globals.css) and its typeface, Lexend. Lexend goes into the
 * slide itself as a data: URL. A link to the kit's lexend.css would also draw it, but the import couldn't read a linked
 * font from inside the slide's sandbox, so the course's style guide, and every slide made later in a session, would lose it.
 * And the slide is fitted only once, here, so it has to have the same typeface on every computer.
 */
let tokens: StyleTokens | undefined;
export function mapTokens(): StyleTokens {
  if (tokens) return tokens;
  const css = fs.readFileSync(path.join(/* turbopackIgnore: true */ process.cwd(), "public", "slide-frame", "lexend.css"), "utf8");
  const src = /src:url\((data:font\/woff2;base64,[A-Za-z0-9+/]+=*)\)/.exec(css)?.[1];
  return (tokens = {
    ...DEFAULT_TOKENS,
    colors: { bg: "#fbfcfe", surface: "#ffffff", text: "#1d2350", muted: "#565e8a", primary: "#1667a8", accent: "#1f7a43", border: "#d3deec" },
    fonts: { heading: "Lexend, system-ui, sans-serif", body: "Lexend, system-ui, sans-serif", mono: "ui-monospace, monospace" },
    ...(src && { fontFaces: [{ family: "Lexend", weight: "100 900", style: "normal", src }] }),
  });
}

/* ---------- where they are kept until the import has them ---------- */

const ID = /^c_[0-9a-z]{6,40}$/;
/** The unit's folder in our storage (lib/storage): maps/<courseId>/unit-<n>/<slide>.html. */
export function unitDir(courseId: string, n: number): string {
  if (!ID.test(courseId) || !Number.isInteger(n) || n < 1) throw new Error("bad unit");
  return `maps/${courseId}/unit-${n}`;
}
export const unitSlideKey = (courseId: string, n: number, i: number) => `${unitDir(courseId, n)}/${i + 1}.html`;

export const readMade = (courseId: string, n: number, i: number): Promise<Buffer | null> => storage().get(unitSlideKey(courseId, n, i));
const saveMade = (courseId: string, n: number, i: number, html: string) => storage().put(unitSlideKey(courseId, n, i), html, { type: "text/html; charset=utf-8" });

/* ---------- one slide ---------- */

export interface MadeSlide {
  html: string;
  title: string;
  repairs: number;
  fallback: boolean;
}

const job = (s: Section, n: number, i: number): SlideJob => ({
  title: s.title, fallbackTitle: s.title, template: s.template, plainText: s.point, parentLabel: "", label: `u${n}.${i + 1}`,
});

/**
 * Writes, checks, renders, looks at and repairs one slide. Throws only when the model can't be reached at all, so the unit
 * can say so; everything else ends in a slide, the plain one at worst. null: a check question that didn't hold twice, which
 * is left out, because a question can't be told more simply.
 */
export async function makeSlide(browser: Browser, ctx: UnitContext & { courseId: string }, unit: { n: number; title: string; sections: Section[] }, i: number, signal?: AbortSignal): Promise<MadeSlide | null> {
  const section = unit.sections[i];
  const j = job(section, unit.n, i);
  const call = { system: slideSystem(ctx), affinityKey: `${ctx.courseId}:map`, signal };
  // The material's own pictures, in a map made from the student's PDF: asked for by number, put in for the render, and
  // kept by their address (lib/roadmap/pictures.ts).
  const pictures = documentOf(ctx.articles)?.document.pictures ?? [];
  const bench: Bench = {
    call, label: j.label,
    read(reply, truncated, template = section.template) {
      const c = checkSlide(reply, { title: section.title, template, truncated });
      return { ...c, issues: [...c.issues, ...pictureIssues(c.html, pictures)] };
    },
    async show(html) {
      const shown = await renderSlide(browser, await showPictures(html, pictures), section.title, mapTokens());
      return { ...shown, html: shown.html && keepPictures(shown.html, pictures) };
    },
  };
  const { text, record } = await callModel({ ...call, nodeKey: j.label, role: "map_slide", user: slideUser(unit, i, ctx.brief.language) });
  let checked = bench.read(text, record.status === "truncated");
  let repairs = 0;

  const repair = async (html: string, issues: FrameIssue[]) => {
    repairs++;
    try {
      const fixed = await callModel({ ...call, nodeKey: j.label, role: "repair", user: repairUser({ title: section.title, html, issues }) });
      return bench.read(fixed.text, fixed.record.status === "truncated");
    } catch (e) {
      console.error(`[maps] slide ${j.label}: repair failed:`, (e as Error).message);
      return null;
    }
  };
  /** `broken`: its words are kept. "": only the plan's point is told, because the words themselves were false. */
  const plain = async (broken: string): Promise<MadeSlide> => {
    const p = plainSlide(j, broken);
    const shown = await bench.show(p.html);
    if (!shown.html) throw new Error(`slide ${j.label}: even the plain slide didn't render`);
    return { html: shown.html, title: section.title, repairs, fallback: true };
  };

  if (checked.issues.length) {
    const fixed = await repair(checked.html || text, checked.issues);
    if (!fixed || fixed.issues.length) {
      console.error(`[maps] slide ${j.label}: still wrong after the repair:`, (fixed ?? checked).issues.map((x) => x.message).join(" | "));
      return plain(fixed?.html || checked.html || text);
    }
    checked = fixed;
  }
  let shown = await bench.show(checked.html);
  if (shown.issues.length && repairs === 0) {
    const fixed = await repair(checked.html, shown.issues);
    if (fixed && !fixed.issues.length) {
      checked = fixed;
      shown = await bench.show(fixed.html);
    }
  }
  if (shown.issues.length || !shown.html) {
    console.error(`[maps] slide ${j.label}: the render finds:`, shown.issues.map((x) => x.message).join(" | "));
    return plain(checked.html);
  }

  // It can be read. Now, is it true? Nobody waits for this: the unit is made in the background.
  const about: AboutSlide = { where: `slide ${i + 1} of unit ${unit.n}`, title: section.title, point: section.point, source: "The articles" };
  const settled = await settleSlide(bench, about, checked.html, shown);
  const asks = section.template === "check_question";
  const keep = (outcome: "kept" | "fixed" | "redrawn" | "plain" | "left_out") => saveCheck({
    kind: "slide", courseId: ctx.courseId, about: `${j.label} ${section.title}`, verdict: settled.verdict, found: settled.found, outcome,
    before: settled.verdict === "wrong" ? checked.html : null,
  }, settled.cost);
  const { outcome } = settled;
  if (outcome === "failed") {
    await keep(asks ? "left_out" : "plain");
    return asks ? null : plain("");
  }
  await keep(outcome);
  return { html: settled.shown?.html ?? shown.html, title: section.title, repairs: repairs + (outcome === "kept" ? 0 : outcome === "fixed" ? 1 : 2), fallback: false };
}

/* ---------- a unit ---------- */

const AT_ONCE = 3;

/**
 * Makes every slide of the unit that isn't on disk yet, three at a time, and keeps each as soon as it's done, so a restart
 * goes on from there. Returns the files in order; null when it stopped starting new slides at `until` with some still to
 * make (a Workflow step has 300 s: the next step makes the rest). A question that was left out has an empty file on disk and isn't
 * in what comes back: only the last slide of a unit can be one (plan.ts), so the others keep their places.
 */
export async function makeUnitSlides(
  browser: Browser, ctx: UnitContext & { courseId: string }, unit: { n: number; title: string; sections: Section[] },
  onSlide: (done: number, total: number, next: Section | null) => void, signal?: AbortSignal, until = Infinity,
): Promise<Buffer[] | null> {
  const total = unit.sections.length;
  const kept = await Promise.all(unit.sections.map((_, i) => readMade(ctx.courseId, unit.n, i)));
  const todo = unit.sections.map((_, i) => i).filter((i) => !kept[i]);
  let done = total - todo.length;
  onSlide(done, total, unit.sections[todo[0]] ?? null);
  let next = 0;
  let left = false;
  const worker = async () => {
    for (let k = next++; k < todo.length; k = next++) {
      if (signal?.aborted) throw new Error("stopped");
      if (Date.now() > until) { left = true; return; }
      const i = todo[k];
      const made = await makeSlide(browser, ctx, unit, i, signal);
      await saveMade(ctx.courseId, unit.n, i, made?.html ?? "");
      done++;
      onSlide(done, total, unit.sections[todo[next]] ?? null);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, todo.length) }, worker));
  if (left) return null;
  const files = await Promise.all(unit.sections.map(async (_, i) => kept[i] ?? (await readMade(ctx.courseId, unit.n, i))!));
  return files.filter((f) => f.length);
}
