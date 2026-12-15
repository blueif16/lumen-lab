import { describe, expect, it } from "vitest";
import { PlanStream } from "../../lib/agents/plan-stream";
import { answerAction, planJson, slidePlan, slidesAction } from "./fake-model";

const tricky = planJson(
  'Say "hi" \\ {to} [the] 猫 😀',
  answerAction('Braces } ] inside, a quote \\" and "type": "slides"'),
  slidesAction(slidePlan("a", 'One {"statusLine": "no"}'), slidePlan("b", "Two\nlines", "a")),
);

function run(chunks: string[]) {
  const log: string[] = [];
  const s = new PlanStream({
    onStatusLine: (l) => log.push(`status ${l}`),
    onAction: (a) => log.push(`action ${JSON.stringify(a)}`),
    onSlide: (x) => log.push(`slide ${JSON.stringify(x)}`),
    onBroken: (m) => log.push(`broken ${m}`),
  });
  chunks.forEach((c) => s.push(c));
  return { log, complete: s.complete };
}

const whole = run([tricky]);

describe("PlanStream", () => {
  it("reads every part, in order", () => {
    const plan = JSON.parse(tricky);
    expect(whole.complete).toBe(true);
    expect(whole.log).toEqual([
      `status ${plan.statusLine}`, `action ${JSON.stringify(plan.actions[0])}`,
      ...plan.actions[1].slides.map((s: unknown) => `slide ${JSON.stringify(s)}`),
    ]);
  });

  it("gives the same result wherever the text is split", () => {
    for (let i = 0; i <= tricky.length; i++) expect(run([tricky.slice(0, i), tricky.slice(i)])).toEqual(whole);
    expect(run([...tricky].flatMap((c) => c.split("")))).toEqual(whole);
  });

  it("handles indented JSON, code fences and a lead-in", () => {
    const pretty = JSON.stringify(JSON.parse(tricky), null, 2);
    expect(run([...`Here's the plan:\n\`\`\`json\n${pretty}\n\`\`\``])).toEqual(whole);
  });

  it("hands each part over as soon as it closes", () => {
    const upTo = (end: string) => run([tricky.slice(0, tricky.indexOf(end) + end.length)]).log.length;
    expect(upTo('😀"')).toBe(1);
    expect(upTo('"maxWords":80')).toBe(1);
    expect(upTo('"maxWords":80}')).toBe(2);
    expect(upTo('"dependsOn":null}')).toBe(3);
  });

  it("is not complete when the text stops early", () => {
    for (let i = 0; i < tricky.length; i++) expect(run([tricky.slice(0, i)]).complete).toBe(false);
  });

  it("reports a part that isn't valid JSON and goes on with the next", () => {
    const { log } = run(['{"statusLine":"x","actions":[{"type":"answer",oops},{"type":"answer","brief":"b","maxWords":50}]}']);
    expect(log[1]).toMatch(/^broken/);
    expect(log[2]).toBe('action {"type":"answer","brief":"b","maxWords":50}');
  });
});
