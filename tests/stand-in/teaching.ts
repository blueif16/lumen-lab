// What the stand-in model (scripts/stand-in-model.ts) says for what comes after an answer's first step, and for the teaching
// evaluation (scripts/teaching-eval). In the app: "get it wrong" and he says something false, notices it, and puts it right in
// his next step; "tell me more than the slide" and the step gets its mark; "what do you mean" and he asks which of two things
// you meant, with nothing marked right or wrong; "how do we know that?" and he looks it up on the web, for real if there is a
// key for it. With "right away" in the second or the third, it is the first thing he says, so it's checked while you read it.
const field = (user: string, name: string) => new RegExp(`"${name}": "((?:[^"\\\\]|\\\\.)*)"`).exec(user)?.[1] ?? "";
type Step = (say: string, at?: string | null, more?: Record<string, unknown>) => unknown;

const WRONG = "The stand-in gets this wrong on purpose", BEYOND = "The stand-in read this somewhere else", LOOKS = "The stand-in is looking that up now";

/** His steps for these questions, or null when it's another one. */
export function taught(user: string, step: Step): unknown[] | null {
  const page = /^\[1\] (.*) \(([^)]*)\)\n- "(.*)"$/m.exec(user);
  if (user.includes("second half of a reply")) {
    return page ? [step(`The first page the stand-in found says this. ${page[3].slice(0, 200)}`, null, { added: `[1] what "${page[1].slice(0, 60)}" says` })]
      : [step("The stand-in couldn't find anything just now.")];
  }
  const asked = field(user, "question");
  if (/get it wrong/i.test(asked)) return [step(`${WRONG}: three comes before two.`), step("And this is its second step.")];
  const atOnce = (first: unknown, second: unknown) => (/right away/i.test(asked) ? [second] : [first, second]);
  if (/more than the slide/i.test(asked)) return atOnce(step("This much is on your slide."), step(`${BEYOND}.`));
  if (/how do we know/i.test(asked)) return [step("The stand-in says first what it knows."), step(`${LOOKS}.`)];
  if (/what do you mean/i.test(asked)) {
    return atOnce(step("There are two things that could be."), step("Which one did you mean?", null, {
      face: "curious", act: { type: "choose", options: [{ label: "The first thing", right: true, reply: "Good." }, { label: "The second thing", right: false, reply: "Good." }] },
    }));
  }
  return null;
}

const comparison = (user: string) => {
  const steps = [...user.matchAll(/^(\d+)\. \((said already|not said yet)\) "(.*?)"(?: \[|$)/gm)].map((m) => ({ n: Number(m[1]), said: m[2] === "said already", say: m[3] }));
  const asked = /one entry for (?:step|each of the steps) ([\d, ]+)/.exec(user)?.[1].split(", ").map(Number) ?? [];
  const looks = steps.some((s) => asked.includes(s.n) && s.say.includes(LOOKS));
  return {
    steps: asked.map((n) => {
      const { say = "", said } = steps.find((s) => s.n === n) ?? {};
      const wrong = say.includes(WRONG), beyond = say.includes(BEYOND);
      return {
        n, record: wrong ? "The stand-in's own record: two comes before three." : "", holds: wrong ? "no" : beyond ? "beyond" : "yes", beyond: beyond ? "what the stand-in read" : null,
        fix: wrong ? `${said ? "I got that wrong just now. " : ""}Two comes before three.` : null, open: /did you mean/i.test(say),
      };
    }),
    look: looks ? /^The student asked[^"]*"(.*)"$/m.exec(user)?.[1] ?? "how do we know" : null,
  };
};

/* ---------- the teaching evaluation: a student who does everything a student can do, and a judge ---------- */

const student = (user: string) => {
  const lines = user.split("\n").filter((l) => /^(He|You): |^ {3}\(/.test(l));
  const last = lines.findLastIndex((l) => l.startsWith("He: "));
  const now = lines.slice(last), said = lines.filter((l) => l.startsWith("You: ")).length;
  const move = (does: string, more = {}) => ({ thinks: "stand-in", belief: said > 4 ? "gone" : "held", does, option: null, text: "", ...more });
  // The wrong answer first, then the one that is marked right.
  if (now.some((l) => /^ {3}\(1\)/.test(l))) return move("pick", { option: /You: \(picks/.test(lines.join("\n")) ? 1 + now.filter((l) => /^ {3}\(\d\)/.test(l)).findIndex((l) => l.includes("second")) : 1 });
  if (/one further|too far/i.test(now[0] ?? "")) return move("pick", { option: 1 + (lines.filter((l) => /^ {3}\(\d\)/.test(l)).slice(-3).findIndex((l) => l.includes("second"))) });
  // Two of the questions above, so that a talk has a correction in it and a question about what they meant.
  return said < 3 ? move("say", { text: ["What do you mean?", "Now get it wrong."][said - 1] ?? "ok" }) : move("go_on");
};
const quoteFrom = (user: string) => (/^Companion: (.*)$/m.exec(user)?.[1] ?? "").replace(/^\[at "[^"]*"\] /, "").slice(0, 80);
const judge = (user: string) => Object.fromEntries(["seen", "tried", "explained", "used", "taken", "wrong", "terms"].map((m, i) =>
  [m, { quote: i % 2 ? "" : quoteFrom(user), why: "The stand-in marks every other one with yes.", yes: i % 2 === 0 }]));

export const teachingAnswers: Record<string, (user: string) => unknown> = {
  check_answer: comparison,
  eval_student: student, eval_paper: (user) => ({ why: "stand-in", option: user.includes("What has happened so far") ? 2 : 1 }), eval_judge: judge,
};
