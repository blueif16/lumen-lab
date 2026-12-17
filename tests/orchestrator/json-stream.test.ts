import { describe, expect, it } from "vitest";
import { JsonStream } from "../../lib/agents/json-stream";

const reply = {
  want: 'Say "hi" \\ {to} [the] 猫 😀', steps: [{ say: 'Braces } ] inside, a quote " and "steps": []', act: { options: [{ label: "a" }] } }, { say: "Two\nlines", act: null }],
  said: ["s1", "s}2"], rest: null,
};
const tricky = JSON.stringify(reply);

function run(chunks: string[]) {
  const log: unknown[] = [];
  const s = new JsonStream({ want: (v) => log.push(v), steps: (v) => log.push(v), said: (v) => log.push(v) }, (m) => log.push(`broken ${m}`));
  chunks.forEach((c) => s.push(c));
  return { log, complete: s.complete };
}
const whole = run([tricky]);

describe("JsonStream", () => {
  it("hands over every part that was asked for, in order", () => {
    expect(whole).toEqual({ log: [reply.want, ...reply.steps, ...reply.said], complete: true });
  });

  it("gives the same result wherever the text is split", () => {
    for (let i = 0; i <= tricky.length; i++) expect(run([tricky.slice(0, i), tricky.slice(i)])).toEqual(whole);
    expect(run([...tricky].flatMap((c) => c.split("")))).toEqual(whole);
  });

  it("handles indented JSON, code fences and a lead-in", () => {
    expect(run([...`Here it is:\n\`\`\`json\n${JSON.stringify(reply, null, 2)}\n\`\`\``])).toEqual(whole);
  });

  it("hands each part over as soon as it closes, and is complete only at the end", () => {
    const upTo = (end: string) => run([tricky.slice(0, tricky.indexOf(end) + end.length)]).log.length;
    expect(upTo('😀"')).toBe(1);
    expect(upTo('{"label":"a"}]}')).toBe(1);
    expect(upTo('{"label":"a"}]}}')).toBe(2);
    for (let i = 0; i < tricky.length; i++) expect(run([tricky.slice(0, i)]).complete).toBe(false);
  });

  it("reports a part that isn't valid JSON and goes on with the next", () => {
    const { log } = run(['{"steps":[{"say":"x",oops},{"say":"y"}]}']);
    expect(log[0]).toMatch(/^broken/);
    expect(log[1]).toEqual({ say: "y" });
  });
});
