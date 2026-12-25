// The slide builder: one call, one repair if the check finds something, then a plain slide made in code. What comes back goes
// to the student at once. Whether it is also true is looked at behind their back (./second-look.ts), and put right in place.
// Whoever lets a slide built here go out starts that look: one that another takes the place of isn't looked at.
import { callModel } from "../fireworks";
import { isGame } from "../formats";
import { agentUser, oneLine, repairUser } from "../prompts/build";
import type { FrameIssue, TemplateName } from "../types";
import { checkSlide, headingOf, textBlocks, type CheckedSlide } from "../validate";
import type { AgentContext } from "./context";
import { fallbackSlide } from "./fallback";
import { lookLater } from "./second-look";

export interface BuiltSlide {
  html: string;
  title: string;
  summary: string;
  template: TemplateName | null;
  repairs: number;
  fallback: boolean;
}

export interface SlideJob {
  /** null: the model writes the title (a button, a chosen format, or an answer turned into a slide). */
  title: string | null;
  /** Only for the plain slide, when the model was free to choose and wrote no heading. */
  fallbackTitle: string;
  /** null: the model chooses. */
  template: TemplateName | null;
  /** What the plain slide may say if the model wrote too little. null: nothing, because the brief is only an instruction. */
  plainText: string | null;
  /** What the slide showed before this repair, in case the repaired one comes without a summary. */
  summary?: string;
  /** Label of the slide it grows from, such as "4". */
  parentLabel: string;
  /** Its own label, for the call log. */
  label: string;
}

const firstSentence = (text: string) => oneLine(text.match(/^[\s\S]*?(?:[.!?](?=\s|$)|[。！？])/)?.[0] ?? text, 160);

function finished(job: SlideJob, slide: CheckedSlide, repairs: number): BuiltSlide {
  return {
    html: slide.html, title: job.title ?? slide.heading ?? job.fallbackTitle,
    summary: slide.summary ?? job.summary ?? firstSentence(textBlocks(slide.html, (el) => /^h[12]$/.test(el.tagName)).join(" ")), template: slide.template, repairs, fallback: false,
  };
}

/** Throws when the first call itself fails (network, timeout) or nothing usable came of it. That slide can be retried. */
export async function buildSlide(ctx: AgentContext, job: SlideJob, handoff: Parameters<typeof agentUser>[0]): Promise<BuiltSlide> {
  const { text, record } = await ctx.gate(() => callModel({
    ...ctx.call, role: "slide_builder", nodeKey: job.label, user: agentUser(handoff),
  }));
  const slide = checkSlide(text, { ...job, truncated: record.status === "truncated" });
  return slide.issues.length ? repaired(ctx, { ...job, summary: slide.summary ?? undefined }, slide.html || text, slide.issues) : finished(job, slide, 0);
}

/** A slide that was shown already, made again: the browser found something. It's another slide now, so it is looked at again. */
export async function repairSlide(ctx: AgentContext, job: SlideJob, html: string, issues: FrameIssue[]): Promise<BuiltSlide> {
  const built = await repaired(ctx, job, html, issues);
  lookLater(ctx, job, built, job.plainText ?? "");
  return built;
}

/** What can't be repaired becomes the plain slide. Throws when there isn't enough to put on one. */
async function repaired(ctx: AgentContext, job: SlideJob, html: string, issues: FrameIssue[]): Promise<BuiltSlide> {
  let last = html;
  try {
    const { text, record } = await ctx.gate(() => callModel({
      ...ctx.call, role: "repair", nodeKey: job.label,
      picture: null, // the repair is about the new slide, and this shows the old one
      user: repairUser({ title: job.title ?? "(write one)", html, issues }),
    }));
    const slide = checkSlide(text, { ...job, truncated: record.status === "truncated" });
    if (!slide.issues.length) return finished(job, slide, 1);
    console.error(`slide ${job.label}: still wrong after the repair:`, slide.issues.map((i) => i.message).join(" | "));
    last = slide.html || html;
  } catch (e) {
    console.error(`slide ${job.label}: repair failed:`, (e as Error).message);
  }
  return plainSlide(job, last);
}

export function plainSlide(job: SlideJob, brokenHtml: string): BuiltSlide {
  const title = job.title ?? headingOf(brokenHtml) ?? job.fallbackTitle;
  const plain = fallbackSlide({ title, text: job.plainText, brokenHtml, parentLabel: job.parentLabel });
  if (!plain) throw new Error("The slide came back broken, with too little in it to show.");
  // A broken game comes back as another kind of slide, and what was written about the game doesn't fit that one.
  const summary = isGame(job.template) ? null : job.summary;
  return {
    html: plain.html, title, summary: summary ?? firstSentence(plain.points.join(" ")), template: plain.template, repairs: 1, fallback: true,
  };
}
