// "I think this is wrong": the student doubts something on a slide, or something he said there. He works it out again from the
// slide itself, and either corrects it or shows why it holds. Every report is kept (`checks`), also when nothing can be
// checked right now: what students doubt says where the lessons are weak.
import { waitUntil } from "@vercel/functions";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { helpFor, type Help } from "../danger";
import { db, first, slides } from "../db";
import { within } from "../ingest/browser";
import { warmBrowser } from "../picture";
import { oneLine } from "../prompts/build";
import { reportUser } from "../prompts/check";
import { slideStill } from "../roadmap/still";
import { affinityKey, appendPath, systemFor, type NodeRow, type SessionRow } from "../sessions";
import type { LessonStep } from "../types";
import { claimsOf, questionsOf } from "../validate";
import { askCheck, noCost } from "./check";
import { saveCheck } from "./checks-store";
import { soFar } from "./lesson-store";
import { inPieces, showSlide } from "./look";
import { correctSlide, styleOf } from "./second-look";
import type { SlideJob } from "./slide-builder";

const answered = z.object({ work: z.string(), verdict: z.enum(["wrong", "holds", "unsure"]), where: z.enum(["slide", "said", ""]), reply: z.string(), fix: z.string() });

export interface ReportReply {
  /** null: it couldn't be checked now. The report is kept. */
  verdict: "wrong" | "holds" | "unsure" | null;
  /** To the student, by him. With verdict null: why not and when again, or "" when the model is away. */
  reply: string;
  /** correcting: the slide is being made right, and GET corrections says when. teachers: it's wrong, and it isn't ours to change. */
  slide: "correcting" | "teachers" | null;
  /** What stands above it, when it's no word about the slide: they read where help is. Nothing is kept then. */
  title?: string;
}

/** They wrote that they're in danger, and he can't look into anything now (../danger.ts). */
export const reportWithHelp = ({ title, words }: Help): ReportReply => ({ verdict: null, reply: words, slide: null, title });

/** They're waiting for his answer. It takes about 1 s to picture the slide; after this he answers from its words. */
const PICTURE_MS = 8_000;

const spoken = (s: LessonStep & { did?: string }) => `${s.say}${s.did ? ` (${s.did})` : ""}`;
/** A question he asked, with the answer that counts as right: that may be what they doubt. */
const keyOf = (s: LessonStep) => (s.act?.type === "choose" ? [`${oneLine(s.say, 200)} Right: ${s.act.options.filter((o) => o.right).map((o) => `"${o.label}"`).join(" and ")}`] : []);

const aboutReport = (session: SessionRow, node: NodeRow, said: string) =>
  ({ kind: "report" as const, sessionId: session.id, courseId: session.courseId, nodeId: node.id, about: `${node.label} ${node.title}`, said });

/** A doubt that can't be looked into now, because they've used up what they may ask. `why`: to the student. */
export async function keepReport(session: SessionRow, node: NodeRow, said: string, why: string): Promise<ReportReply> {
  await saveCheck({ ...aboutReport(session, node, said), verdict: "unchecked", found: "not looked into: they had asked all they may for now", outcome: "noted", reply: why }, noCost());
  return { verdict: null, reply: why, slide: null };
}

/** `node`: a slide of this session that is ready. Never throws because of the model. */
export async function recheck(session: SessionRow, node: NodeRow, said: string): Promise<ReportReply> {
  const own = node.kind === "branch";
  const cost = noCost();
  const slide = node.slideId ? await first(db.select({ html: slides.html, text: slides.text }).from(slides).where(eq(slides.id, node.slideId)).limit(1)) : undefined;
  const html = own ? node.html : slide?.html ?? "";
  // The teacher's slide stays as it is and can be read where it is.
  const about = { ...aboutReport(session, node, said), before: own ? html : null };
  try {
    const picture = own
      ? styleOf(session.id).then(async (tokens) => showSlide(await warmBrowser(), html, node.title, tokens)).then((s) => s.picture)
      : slideStill(node.slideId!).then((s) => (Buffer.isBuffer(s) ? `data:image/webp;base64,${s.toString("base64")}` : null));
    const [seen, lesson, system] = await Promise.all([
      within(picture, PICTURE_MS, `picturing slide ${node.label}`).catch((e) => { console.error("picturing a doubted slide failed:", (e as Error).message); return null; }), soFar(session.id, node.id, undefined), systemFor(session),
    ]);
    const steps = lesson.before;
    const call = { system, affinityKey: affinityKey(session), packVersion: session.packVersion };
    const { verdict, where, reply, fix } = await askCheck(call, {
      name: `report ${node.label}`, role: "live", schema: answered, cost, picture: seen,
      user: reportUser({
        where: `slide ${node.label}`, title: node.title, said, own, pictured: !!seen,
        words: own ? claimsOf(html) : (slide?.text ?? "").split("\n").filter((l) => l.trim()).slice(0, 60), lesson: steps.map(spoken).slice(-14),
        keys: [...(own ? questionsOf(html) ?? [] : []).map((q) => `${oneLine(q.ask, 200)} Right: ${q.right.map((i) => `"${q.options[i]}"`).join(" and ")}`), ...steps.flatMap(keyOf)],
      }),
    });
    const wrong = verdict === "wrong";
    const correcting = wrong && where === "slide" && own;
    await saveCheck({ ...about, verdict: verdict === "unsure" ? "unchecked" : verdict, found: wrong ? fix || reply : "", outcome: wrong ? "noted" : "kept", reply }, cost);
    if (correcting) {
      // He has just told them what is so, so the news that it's fixed doesn't say it again.
      const known = { verdict: "wrong" as const, told: "", issues: [...inPieces(`The student found a mistake. What is so: ${reply}`), ...inPieces(`To put that right: ${fix}`)] };
      waitUntil(correctSlide(call, { node, job: jobOf(node), point: node.brief ?? "" }, known).catch((e) => console.error("correcting a reported slide:", (e as Error).message)));
    } else if (wrong) {
      // Said once, it's in the path, and every answer after this one reads it.
      await appendPath(session.id, `- On slide ${node.label} the student found a mistake in ${where === "slide" ? "what the slide says" : "what you had said"}. What is so: ${oneLine(reply, 400)}\n`);
    }
    return { verdict, reply: reply.trim(), slide: correcting ? "correcting" : wrong && where === "slide" ? "teachers" : null };
  } catch (e) {
    console.error(`a report on slide ${node.label} couldn't be checked:`, (e as Error).message);
    const help = helpFor(said);
    if (help) return reportWithHelp(help);
    await saveCheck({ ...about, verdict: "unchecked", found: (e as Error).message.slice(0, 300), outcome: "noted" }, cost);
    return { verdict: null, reply: "", slide: null };
  }
}

/** What the slide was asked to be, as far as a correction needs it: it stays the kind of slide it is, with its title. */
const jobOf = (node: NodeRow): SlideJob => ({
  title: node.title, fallbackTitle: node.title, template: node.template, plainText: node.brief || null, summary: node.summary, parentLabel: node.label.replace(/\.[^.]+$/, ""), label: node.label,
});
