// A second look at a finished slide (docs/design/checks.md). The checks in lib/validate.ts and in the frame see markup and
// layout; of 25 drawings made free by hand 18 were false and passed all of them. So the slide is drawn as the student would
// see it and goes to a model that sees. It first says what the picture shows, and only then holds that against the title, the
// labels and what is so. A quiz or a game is answered blind instead (./check.ts).
// What is found goes into the usual repair. A drawing that is still wrong is told with boxes and arrows, which the page
// places itself and which were right 36 times out of 39. What doesn't hold then either isn't shown.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import type { Browser } from "playwright-core";
import sharp from "sharp";
import { z } from "zod";
import { callModel } from "../fireworks";
import { FAKE_ORIGIN, openPage, within } from "../ingest/browser";
import { fallbackFontDirs } from "../ingest/fonts";
import { repairUser } from "../prompts/build";
import { lookUser, redrawUser } from "../prompts/check";
import { buildSrcdoc } from "../slide-kit/srcdoc";
import type { FrameIssue, StyleTokens, TemplateName } from "../types";
import { claimsOf, drawingIn, questionsOf, type CheckedSlide } from "../validate";
import { askCheck, checkQuestions, noCost, type Cost } from "./check";
import type { AgentContext } from "./context";

type Call = AgentContext["call"];

/* ---------- drawing it as the student sees it ---------- */

export interface Shown {
  issues: FrameIssue[];
  /** The slide as it stands, without scripts. null when the frame never answered. */
  html: string | null;
  /** What it looks like, as a data: URL. null when no picture could be taken. */
  picture: string | null;
}

/** Wide enough to read the smallest label; the picture is sent with the call, so its size is time. */
const PICTURE_WIDTH = 1280;

/** Puts the slide in a frame like the student's, waits for its report, and takes its snapshot and its picture. */
export async function renderSlide(browser: Browser, fragment: string, title: string, tokens: StyleTokens): Promise<Shown> {
  const { page, context } = await openPage(browser, {
    served: { "/": { body: "<!doctype html><meta charset=\"utf-8\"><body style=\"margin:0\">", contentType: "text/html; charset=utf-8" } },
  });
  try {
    await page.goto(FAKE_ORIGIN);
    const token = randomUUID();
    const doc = buildSrcdoc({ html: fragment, title, tokens }, { token, origin: FAKE_ORIGIN, source: "generated", interactive: false });
    const shown = await within(page.evaluate(({ doc, token }) => new Promise<{ issues: FrameIssue[]; html: string | null }>((done) => {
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
    const picture = shown.html === null ? null : await page.screenshot({ animations: "disabled", timeout: 5_000 })
      .then((png) => sharp(png).resize({ width: PICTURE_WIDTH }).webp({ quality: 80 }).toBuffer())
      .then((webp) => `data:image/webp;base64,${webp.toString("base64")}`)
      .catch((e) => { console.error("picturing a slide failed:", (e as Error).message); return null; });
    return { ...shown, picture };
  } finally {
    await context.close().catch(() => {});
  }
}

/**
 * What the look is given to see. A label game shows empty places and shuffled names until it's solved, which says nothing
 * about whether it's right, so it is drawn with every name where the slide says it belongs: as the student has it in the end.
 */
export const asSolved = (html: string) => html.replace(/(<section\b[^>]*\bclass=["'][^"']*)\bgame_label\b/i, "$1concept_diagram");

/** On Vercel only the routes named in next.config.ts (DRAWS) carry the fonts for arrows, maths and Chinese. */
const lettersMissing = () => !!process.env.VERCEL && fallbackFontDirs().some((dir) => !existsSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "node_modules", dir)));

/** renderSlide for a slide that is going to be looked at. */
export async function showSlide(browser: Browser, fragment: string, title: string, tokens: StyleTokens): Promise<Shown> {
  const shown = await renderSlide(browser, fragment, title, tokens);
  // With empty boxes for its arrows and letters, a true slide would be called false and changed.
  if (lettersMissing()) return { ...shown, picture: null };
  const solved = asSolved(fragment);
  return solved === fragment || !shown.picture ? shown : { ...shown, picture: (await renderSlide(browser, solved, title, tokens)).picture };
}

/* ---------- looking ---------- */

export interface Finding { what: string; why: string; fix: string }
const looked = z.object({ shows: z.string(), wrong: z.array(z.object({ what: z.string(), why: z.string(), fix: z.string() })) });

/** What a slide is, for whoever looks at it. */
export interface AboutSlide {
  /** "slide 4.a", "slide 2 of unit 1". */
  where: string;
  title: string;
  /** What it was meant to get across. */
  point: string;
  /** Where its facts come from, as the system message calls it. */
  source: "The slide records" | "The articles";
}

export type Seen =
  | { verdict: "holds" }
  /** issues: for the repair. told: what is so, for the student, or "". */
  | { verdict: "wrong"; issues: FrameIssue[]; told: string }
  | { verdict: "unchecked"; reason: string };

/** The repair cuts each issue at 400 characters, so a longer one is told in several. */
const MOST = 390;
export function inPieces(text: string): FrameIssue[] {
  const sentences = text.replace(/\s+/g, " ").trim().split(/(?<=[.!?]["'”’»)]*) |(?<=[。！？][”」』）]*)(?![”」』）])/u);
  const out: string[] = [];
  for (const sentence of sentences) {
    const last = out.at(-1);
    if (last !== undefined && last.length + 1 + sentence.length <= MOST) out[out.length - 1] = `${last} ${sentence}`;
    else for (let i = 0; i < sentence.length; i += MOST) out.push(sentence.slice(i, i + MOST));
  }
  return out.filter((message) => message.trim()).map((message) => ({ kind: "error", message }));
}

/** Goes over one finished slide. Never throws. `picture`: from renderSlide. */
export async function examineSlide(call: Call, s: AboutSlide & { html: string; picture: string | null }, cost: Cost = noCost()): Promise<Seen> {
  const questions = questionsOf(s.html);
  // A picture from the course's material counts too: what is said about it was written by someone who never saw it.
  const drawn = drawingIn(s.html) !== null || /<img\b/i.test(s.html);
  if (drawn && !s.picture) return { verdict: "unchecked", reason: "there is no picture of it" };
  const picture = drawn ? s.picture : null;
  if (questions) {
    const verdicts = await checkQuestions(call, questions, s.where, [], cost, picture);
    const bad = verdicts.flatMap((v, i) => (v.verdict === "wrong" ? inPieces(`The question "${questions[i].ask}" doesn't hold. ${v.reason}`) : []));
    if (bad.length) return { verdict: "wrong", issues: bad, told: "" };
    const open = verdicts.find((v) => v.verdict === "unchecked");
    if (open?.verdict === "unchecked") return { verdict: "unchecked", reason: open.reason };
    if (!drawn) return { verdict: "holds" };
    // A question asked about a drawing can have the right key and a false drawing, so that is looked at as well.
  }
  try {
    const { wrong } = await askCheck(call, {
      name: s.where, schema: looked, cost, picture,
      user: lookUser({ where: s.where, point: s.point, claims: claimsOf(s.html), drawn, source: s.source }),
    });
    if (!wrong.length) return { verdict: "holds" };
    return {
      verdict: "wrong", told: wrong[0].why.trim(),
      issues: wrong.flatMap((w) => [...inPieces(`The slide teaches something false. It shows: ${w.what} In fact: ${w.why}`), ...inPieces(`To put that right: ${w.fix}`)]),
    };
  } catch (e) {
    if (!call.signal?.aborted) console.error(`second look at ${s.where}:`, (e as Error).message);
    return { verdict: "unchecked", reason: (e as Error).message };
  }
}

/* ---------- putting it right ---------- */

/** How slides are read and drawn where this one is made: a session, or a course that is being written. */
export interface Bench {
  call: Call;
  /** For the call log: "4.a". */
  label: string;
  /** The model's reply as a slide, with what the code finds wrong with it. `template`: when it isn't the slide's own. */
  read(reply: string, truncated: boolean, template?: TemplateName): CheckedSlide;
  show(html: string): Promise<Shown>;
}

export interface Settled {
  verdict: Seen["verdict"];
  /** kept: as it was. fixed, redrawn: `slide` and `shown` are the new one. failed: nothing true came of it. */
  outcome: "kept" | "fixed" | "redrawn" | "failed";
  slide: CheckedSlide | null;
  shown: Shown | null;
  /** What was wrong at first, in the words the repair got. */
  found: string;
  told: string;
  cost: Cost;
}

/**
 * Looks at a slide and puts it right if it says something false. `known`: what is wrong with it, when that's known already.
 * Each correction is held to everything the first version was: the code's check, the frame's, and another look.
 */
export async function settleSlide(b: Bench, about: AboutSlide, html: string, shown: Shown, known?: Extract<Seen, { verdict: "wrong" }>): Promise<Settled> {
  const cost = noCost();
  const t0 = performance.now();
  const first = known ?? await examineSlide(b.call, { ...about, html, picture: shown.picture }, cost);
  const end = (s: Pick<Settled, "outcome"> & Partial<Settled>): Settled => ({
    verdict: first.verdict, slide: null, shown: null, found: first.verdict === "wrong" ? first.issues.map((i) => i.message).join(" ") : "", told: first.verdict === "wrong" ? first.told : "",
    ...s, cost: { ...cost, ms: Math.round(performance.now() - t0) },
  });
  if (first.verdict !== "wrong") return end({ outcome: "kept" });

  /** One call for a new version. A string: why it can't be used. */
  const attempt = async (user: string, template?: TemplateName): Promise<{ slide: CheckedSlide; shown: Shown } | string[]> => {
    try {
      cost.calls++;
      const { text, record } = await callModel({ ...b.call, eventId: undefined, role: "repair", nodeKey: b.label, picture: null, user });
      cost.tokensIn += record.promptTokens ?? 0;
      cost.tokensOut += record.completionTokens ?? 0;
      const slide = b.read(text, record.status === "truncated", template);
      if (slide.issues.length) return slide.issues.map((i) => i.message);
      if (template && drawingIn(slide.html) !== "flow") return ["It has no boxes and arrows."];
      const now = await b.show(slide.html);
      if (now.issues.length || !now.html) return now.issues.map((i) => i.message);
      const seen = await examineSlide(b.call, { ...about, html: slide.html, picture: now.picture }, cost);
      // One that was wrong before has to be seen to be right now.
      return seen.verdict === "holds" ? { slide, shown: now } : seen.verdict === "wrong" ? seen.issues.map((i) => i.message) : [seen.reason];
    } catch (e) {
      return [(e as Error).message];
    }
  };

  const fixed = await attempt(repairUser({ title: about.title, html, issues: first.issues }));
  if (!Array.isArray(fixed)) return end({ outcome: "fixed", ...fixed });
  if (![null, "flow"].includes(drawingIn(html))) {
    const flow = await attempt(redrawUser({ title: about.title, point: about.point, html, wrong: first.issues.map((i) => i.message) }), "concept_diagram");
    if (!Array.isArray(flow)) return end({ outcome: "redrawn", ...flow });
    fixed.push(...flow);
  }
  console.error(`${about.where}: false, and still not right after another try:`, fixed.join(" | "));
  return end({ outcome: "failed" });
}
