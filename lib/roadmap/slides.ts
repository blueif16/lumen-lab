// A unit's slides: each one written by the model in the kit's templates, checked like every slide the app makes, then
// rendered in Chromium exactly as the app renders a slide it made (runtime.js fits it, places its boxes and arrows, draws
// its maths and measures the result). What the render finds goes to one repair. The finished slide is then taken as the
// frame's own snapshot: a document without scripts that looks the same, which the import reads like any uploaded file.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright";
import { plainSlide, type SlideJob } from "../agents/slide-builder";
import { callModel } from "../fireworks";
import { FAKE_ORIGIN, openPage, within } from "../ingest/browser";
import { repairUser } from "../prompts/build";
import { slideSystem, slideUser, type UnitContext } from "../prompts/maps";
import { buildSrcdoc } from "../slide-kit/srcdoc";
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

/* ---------- rendering, as the app does ---------- */

interface Rendered {
  issues: FrameIssue[];
  /** The slide as it stands, without scripts. null when the frame never answered. */
  html: string | null;
}

/** Puts the slide in a frame like the student's, waits for its report, and asks for its snapshot. */
export async function renderSlide(browser: Browser, fragment: string, title: string): Promise<Rendered> {
  const { page, context } = await openPage(browser, {
    served: { "/": { body: "<!doctype html><meta charset=\"utf-8\"><body style=\"margin:0\">", contentType: "text/html; charset=utf-8" } },
  });
  try {
    await page.goto(FAKE_ORIGIN);
    const token = randomUUID();
    const doc = buildSrcdoc({ html: fragment, title, tokens: mapTokens() }, { token, origin: FAKE_ORIGIN, source: "generated", interactive: false });
    return await within(page.evaluate(({ doc, token }) => new Promise<{ issues: FrameIssue[]; html: string | null }>((done) => {
      const frame = document.createElement("iframe");
      let issues: FrameIssue[] | null = null;
      const hear = (e: MessageEvent) => {
        if (e.source !== frame.contentWindow || e.data?.token !== token) return;
        if (e.data.type === "report") {
          issues = e.data.issues;
          frame.contentWindow!.postMessage({ type: "snapshot", id: "map", bbox: [0, 0, 1, 1] }, "*");
        }
        if (e.data.type === "snapshot") { removeEventListener("message", hear); done({ issues: issues ?? [], html: e.data.html }); }
      };
      addEventListener("message", hear);
      setTimeout(() => done({ issues: issues ?? [{ kind: "error", message: "The slide never reported back." }], html: null }), 15_000);
      frame.setAttribute("sandbox", "allow-scripts");
      frame.style.cssText = "width:1920px;height:1080px;border:0;display:block";
      frame.srcdoc = doc;
      document.body.append(frame);
    }), { doc, token }), 20_000, "Rendering the slide");
  } finally {
    await context.close().catch(() => {});
  }
}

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
 * Writes, checks, renders and repairs one slide. Throws only when the model can't be reached at all, so the unit can say
 * so; everything else ends in a slide, the plain one at worst.
 */
export async function makeSlide(browser: Browser, ctx: UnitContext & { courseId: string }, unit: { n: number; title: string; sections: Section[] }, i: number, signal?: AbortSignal): Promise<MadeSlide> {
  const section = unit.sections[i];
  const j = job(section, unit.n, i);
  const call = { system: slideSystem(ctx), affinityKey: `${ctx.courseId}:map`, nodeKey: j.label, signal };
  // The material's own pictures, in a map made from the student's PDF: asked for by number, put in for the render, and
  // kept by their address (lib/roadmap/pictures.ts).
  const pictures = documentOf(ctx.articles)?.document.pictures ?? [];
  const check = (reply: string, truncated: boolean) => {
    const c = checkSlide(reply, { title: section.title, template: section.template, truncated });
    return { ...c, issues: [...c.issues, ...pictureIssues(c.html, pictures)] };
  };
  const render = async (html: string) => {
    const shown = await renderSlide(browser, await showPictures(html, pictures), section.title);
    return { ...shown, html: shown.html && keepPictures(shown.html, pictures) };
  };
  const { text, record } = await callModel({ ...call, role: "map_slide", user: slideUser(unit, i, ctx.brief.language) });
  let checked = check(text, record.status === "truncated");
  let repairs = 0;

  const repair = async (html: string, issues: FrameIssue[]) => {
    repairs++;
    try {
      const fixed = await callModel({ ...call, role: "repair", user: repairUser({ title: section.title, html, issues }) });
      return check(fixed.text, fixed.record.status === "truncated");
    } catch (e) {
      console.error(`[maps] slide ${j.label}: repair failed:`, (e as Error).message);
      return null;
    }
  };
  const plain = async (broken: string): Promise<MadeSlide> => {
    const p = plainSlide(j, broken);
    const shown = await render(p.html);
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
  const shown = await render(checked.html);
  if (shown.issues.length && repairs === 0) {
    const fixed = await repair(checked.html, shown.issues);
    if (fixed && !fixed.issues.length) {
      const again = await render(fixed.html);
      if (!again.issues.length && again.html) return { html: again.html, title: section.title, repairs, fallback: false };
      console.error(`[maps] slide ${j.label}: the render still finds:`, again.issues.map((x) => x.message).join(" | "));
      return plain(fixed.html);
    }
  }
  if (shown.issues.length || !shown.html) {
    console.error(`[maps] slide ${j.label}: the render finds:`, shown.issues.map((x) => x.message).join(" | "));
    return plain(checked.html);
  }
  return { html: shown.html, title: section.title, repairs, fallback: false };
}

/* ---------- a unit ---------- */

const AT_ONCE = 3;

/**
 * Makes every slide of the unit that isn't on disk yet, three at a time, and keeps each as soon as it's done, so a restart
 * goes on from there. Returns the files in order; null when it stopped starting new slides at `until` with some still to
 * make (a Workflow step has 300 s: the next step makes the rest).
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
      await saveMade(ctx.courseId, unit.n, i, made.html);
      done++;
      onSlide(done, total, unit.sections[todo[next]] ?? null);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, todo.length) }, worker));
  if (left) return null;
  return Promise.all(unit.sections.map(async (_, i) => kept[i] ?? (await readMade(ctx.courseId, unit.n, i))!));
}
