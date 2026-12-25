// The second look (./look.ts) at a slide that was made in a lesson. The student gets the slide at once, as before, and the
// look runs behind it. When something on it is false, the slide is corrected in its place, he knows it in every answer
// after that, and the student is told what was wrong (app/api/sessions/[id]/corrections).
import { waitUntil } from "@vercel/functions";
import { and, eq, isNull, notExists } from "drizzle-orm";
import { wantedBy } from "../buttons";
import { answers, db, first, lessons, nodes, packs, places, sessions } from "../db";
import { sleep } from "../db/shared";
import { isGame } from "../formats";
import { warmBrowser } from "../picture";
import { oneLine } from "../prompts/build";
import { appendPath, type NodeRow } from "../sessions";
import { DEFAULT_TOKENS, FORMATS, PRESETS, type StyleTokens } from "../types";
import { checkSlide } from "../validate";
import type { Cost } from "./check";
import { looksOn, saveCheck } from "./checks-store";
import type { AgentContext } from "./context";
import { examineSlide, settleSlide, showSlide, type AboutSlide, type Bench, type Seen } from "./look";
import { plainSlide, type BuiltSlide, type SlideJob } from "./slide-builder";

/** Starts the look and returns at once. `point`: what the slide was meant to get across, as soon as that is known. */
export function lookLater(ctx: AgentContext, job: SlideJob, built: BuiltSlide, point: string | Promise<string>): void {
  // A plain slide is made of words that have been checked, or of nothing else than its brief.
  if (!looksOn() || !ctx.call.eventId || built.fallback) return;
  waitUntil(lookAtMade(ctx, job, built, point).catch((e) => console.error(`second look at slide ${job.label}:`, (e as Error).message)));
}

const SAVED_WITHIN_MS = 10_000;
/** The slide in the database, once it's saved as it was built. null: the question was taken back, or it's another slide by now. */
async function savedNode(eventId: string, label: string, html: string): Promise<NodeRow | null> {
  for (const end = Date.now() + SAVED_WITHIN_MS; ; await sleep(200)) {
    const row = await first(db.select().from(nodes).where(and(eq(nodes.eventId, eventId), eq(nodes.label, label))).limit(1));
    if (row?.status === "ready" && row.html === html) return row;
    if (Date.now() > end) return null;
  }
}

/** The colours and type of the course, as the student's page has them. */
export async function styleOf(sessionId: string): Promise<StyleTokens> {
  const row = await first(db.select({ json: packs.json }).from(sessions)
    .innerJoin(packs, and(eq(packs.courseId, sessions.courseId), eq(packs.version, sessions.packVersion))).where(eq(sessions.id, sessionId)).limit(1));
  return row?.json.style ?? DEFAULT_TOKENS;
}

/** What a button or a format stands for, which is what a slide made at the press of one was ordered with (lib/buttons.ts). */
const ORDERS = [...PRESETS.map((preset) => wantedBy({ question: null, preset }, null)!), ...FORMATS.map((format) => wantedBy({ question: null, preset: null, format }, null)!)];
/**
 * What the slide was to say, in words that can stand on a plain one. null when there are none: "The student wants to test
 * themselves" and "An ordering game with seven cards" are for whoever builds the slide, and no student should read them.
 */
async function ordered(node: NodeRow, job: SlideJob): Promise<string | null> {
  const answer = await first(db.select({ text: answers.text }).from(answers).where(eq(answers.promotedNodeId, node.id)).limit(1));
  if (answer) return answer.text;
  if (isGame(job.template)) return null;
  return job.plainText && !ORDERS.some((order) => job.plainText!.startsWith(order)) ? job.plainText : null;
}

/** The plain slide that takes a false one's place. Its words are checked as well: the mistake may have been in the order already. */
async function plainly(bench: Bench, about: AboutSlide, node: NodeRow, job: SlideJob, told: string, cost: Cost): Promise<BuiltSlide | null> {
  const make = (plainText: string) => plainSlide({ ...job, title: job.title ?? node.title, plainText, summary: undefined }, "");
  const words = await ordered(node, job);
  if (words) {
    const plain = make(words);
    if ((await examineSlide(bench.call, { ...about, html: plain.html, picture: null }, cost)).verdict === "holds") return plain;
  }
  return told ? make(told) : null;
}

export type Corrected = { outcome: "kept" | "fixed" | "redrawn" | "plain" | "left_out"; html: string } | null;

export interface Subject { node: NodeRow; job: SlideJob; point: string }

/** Looks at it, corrects it if needed, and keeps the record. null: it was changed or taken back meanwhile. */
export async function lookAtMade(ctx: AgentContext, job: SlideJob, built: BuiltSlide, point: string | Promise<string>): Promise<Corrected> {
  const node = await savedNode(ctx.call.eventId!, job.label, built.html);
  return node && correctSlide(ctx.call, { node, job, point: await point });
}

/** `known`: what is wrong with it, when a student's report has settled that already. */
export async function correctSlide(from: AgentContext["call"], { node, job, point }: Subject, known?: Extract<Seen, { verdict: "wrong" }>): Promise<Corrected> {
  const tokens = await styleOf(node.sessionId);
  const bench: Bench = {
    // The same system message as the slide was written under, so it comes from the cache. The student may well have gone on
    // to something else, which is no reason to leave a false slide standing.
    call: { ...from, eventId: undefined, picture: null, signal: undefined }, label: node.label,
    read: (reply, truncated, template) => checkSlide(reply, { title: job.title, template: template ?? job.template, truncated }),
    show: async (html) => showSlide(await warmBrowser(), html, node.title, tokens),
  };
  const about = { where: `slide ${node.label}`, title: node.title, point, source: "The slide records" as const };
  const t0 = performance.now();
  const shown = await bench.show(node.html);
  const drawnMs = Math.round(performance.now() - t0);
  const settled = await settleSlide(bench, about, node.html, shown, known);
  settled.cost.ms += drawnMs; // the browser's part is part of what the look costs
  const record = { kind: "slide" as const, sessionId: node.sessionId, nodeId: node.id, about: `${node.label} ${node.title}`, verdict: settled.verdict, found: settled.found };
  if (settled.outcome === "kept") {
    await saveCheck({ ...record, outcome: "kept" }, settled.cost);
    return { outcome: "kept", html: node.html };
  }

  let set: Partial<NodeRow>;
  let outcome: "fixed" | "redrawn" | "plain" | "left_out";
  const { slide } = settled;
  if (settled.outcome !== "failed" && slide) {
    outcome = settled.outcome;
    set = { html: slide.html, title: job.title ?? slide.heading ?? node.title, summary: slide.summary ?? node.title, template: slide.template, repairs: 1 };
  } else {
    const plain = await plainly(bench, about, node, job, settled.told, settled.cost);
    if (plain) {
      const { html, title, summary, template, repairs, fallback } = plain;
      outcome = "plain";
      set = { html, title, summary, template, repairs, fallback };
    } else {
      outcome = "left_out";
      set = { status: "failed", error: `It said something false: ${settled.found}`.slice(0, 300) };
    }
  }

  const changed = await db.transaction(async (tx) => {
    // Only while it is still the slide that was looked at. One that was made again meanwhile gets its own look.
    const [row] = await tx.update(nodes).set({ ...set, updatedAt: Date.now() }).where(and(eq(nodes.id, node.id), eq(nodes.html, node.html), eq(nodes.status, "ready"))).returning();
    if (!row) return null;
    // A lesson nobody has begun was written for the false slide. It is written again when they get there.
    await tx.update(lessons).set({ status: "failed" }).where(and(eq(lessons.nodeId, node.id), isNull(lessons.aside),
      notExists(tx.select({ id: places.nodeId }).from(places).where(and(eq(places.sessionId, node.sessionId), eq(places.nodeId, node.id))))));
    await appendPath(node.sessionId, correctionLine(node.label, row.title, settled.found, outcome === "left_out" ? null : row.summary), tx);
    return row;
  });
  if (!changed) return null;
  await saveCheck({ ...record, outcome, before: node.html, reply: settled.told }, settled.cost);
  return { outcome, html: changed.html };
}

/** For the session's path: what he said and drew before is in there too, and this one counts. */
export const correctionLine = (label: string, title: string, found: string, now: string | null) =>
  `- Slide ${label} "${oneLine(title, 100)}" was wrong and was corrected. What was wrong: ${oneLine(found, 300)}${now ? ` It now shows: ${oneLine(now, 220)}` : " It was taken away."}\n`;
