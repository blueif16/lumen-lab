// A scripted callModel. Each role has a function that returns what the model would reply.
import type { CallOptions, CallResult } from "../../lib/fireworks";
import type { CallRecord, CallRole } from "../../lib/types";

export type Reply = string | { text: string; status?: CallRecord["status"]; chunk?: number } | Error;
type Script = (opts: CallOptions, nth: number) => Reply | Promise<Reply>;

export const fake = {
  calls: [] as CallOptions[],
  script: {} as Partial<Record<CallRole, Script>>,
  /** How long a call says it took. */
  totalMs: (() => 1) as (opts: CallOptions) => number,
  inFlight: 0,
  peak: 0,
  reset() {
    this.calls = [];
    this.script = {};
    this.totalMs = () => 1;
    this.inFlight = this.peak = 0;
  },
  of: (role: CallRole) => fake.calls.filter((c) => c.role === role),
};

export const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));

export async function callModel(opts: CallOptions): Promise<CallResult> {
  const nth = fake.of(opts.role).length;
  fake.calls.push(opts);
  fake.peak = Math.max(fake.peak, ++fake.inFlight);
  try {
    const reply = (await fake.script[opts.role]?.(opts, nth)) ?? "";
    if (reply instanceof Error) throw reply;
    const { text, status = "ok", chunk = 7 } = typeof reply === "string" ? { text: reply } : reply;
    for (let i = 0; i < text.length; i += chunk) {
      opts.onDelta?.(text.slice(i, i + chunk));
      await tick();
    }
    return { text, record: { status, totalMs: fake.totalMs(opts) } as CallRecord };
  } finally {
    fake.inFlight--;
  }
}

/** JSON inside an agent's user message. */
export const handoff = (opts: CallOptions) => JSON.parse(opts.user.split("\n\n")[0].slice(opts.user.indexOf("\n") + 1)) as Record<string, string>;

export const slideHtml = (title: string, summary = `${title} in one line.`, extra = "") =>
  `<section data-slide><h1>${title}</h1><p>Body of ${title}.</p>${extra}\n<!-- summary: ${summary} -->\n</section>`;
export const buildFromHandoff = (opts: CallOptions) => slideHtml(handoff(opts).title ?? "A title of its own");

export const planJson = (statusLine: string, ...actions: unknown[]) => JSON.stringify({ statusLine, actions });
export const answerAction = (brief = "Say it briefly.", maxWords = 80) => ({ type: "answer", brief, maxWords });
export const slidePlan = (key: string, title: string, dependsOn: string | null = null) =>
  ({ key, title, template: "concept_bullets", brief: `About ${title}.`, dependsOn });
export const slidesAction = (...slides: unknown[]) => ({ type: "slides", slides });
