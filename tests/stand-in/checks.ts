// What the stand-in model (scripts/stand-in-model.ts) answers for a slide of the companion's own and for the checks, so the
// whole path can be seen in the app: ask "draw it with a mistake" and the slide comes with its arrow the wrong way round;
// a few seconds later it is looked at, found wrong, corrected in its place, and the student is told. "draw it" alone comes
// right at once. "I think this is wrong" finds a mistake when the note says "wrong", and shows why it holds otherwise.
const field = (user: string, name: string) => new RegExp(`"${name}": "((?:[^"\\\\]|\\\\.)*)"`).exec(user)?.[1] ?? "";

const MISTAKE = "the arrow points into the cell";
const slide = (title: string, right: boolean) => `<section data-slide class="concept_diagram" lang="en">
<h1>${title}</h1>
<div class="body"><figure><svg viewBox="0 0 1000 600" role="img"><title>${right ? "Water leaves the cell" : MISTAKE}</title>
<circle cx="380" cy="300" r="190" class="fill-1"/>
${right ? '<line x1="430" y1="300" x2="820" y2="300" class="arrow stroke-2"/>' : '<line x1="820" y1="300" x2="430" y2="300" class="arrow stroke-2"/>'}
<text x="300" y="310">Cell</text><text x="700" y="250">Salt water</text></svg>
<figcaption>Water leaves the cell. (The stand-in drew this.)</figcaption></figure></div>
<!-- summary: ${right ? "Water leaves a cell in salt water." : MISTAKE} -->
</section>`;

/** The act of making a slide, for the "live" role: the stand-in's own answer when they ask for a drawing. */
export const drawingAsked = (question: string) => (/\bdraw/i.test(question)
  ? { type: "make", material: null, format: "drawing", title: "Water leaves the cell", brief: `Water leaves a cell in salt water.${/mistake/i.test(question) ? " With a mistake." : ""}` } : null);

export const checkAnswers: Record<string, (user: string) => unknown> = {
  slide_builder: (user) => slide(field(user, "title") || "Water leaves the cell", !/with a mistake/i.test(field(user, "brief"))),
  repair: (user) => slide(/^Title: (.+)$/m.exec(user)?.[1] ?? "Water leaves the cell", true),
  check_slide: (user) => (user.includes(MISTAKE)
    ? { shows: "A round cell. An arrow starts in the salt water and ends inside the cell.", wrong: [{ what: "The arrow points into the cell.", why: "In salt water, the water moves out of the cell.", fix: "Turn the arrow round, so it starts in the cell." }] }
    : { shows: "A round cell with an arrow out of it.", wrong: [] }),
  /** It can't know which answer is right, so it says that the question can't be settled only when told to. */
  check_question: (user) => ({ questions: [...user.matchAll(/^## Question (\d+)\n(.*)$/gm)].map((m) => {
    const options = user.slice(m.index).split("\n## Question")[0].match(/^\d+\. .*$/gm) ?? [];
    const second = options.findIndex((o) => /second/i.test(o)) + 1;
    return { question: Number(m[1]), because: "The stand-in goes by the word \"second\".", fits: [second || 1] };
  }) }),
  check_plan: () => ({ wrong: [] }),
  check_report: (user) => {
    const said = /They wrote:\n([^\n]*)/.exec(user)?.[1] ?? "";
    const own = !user.includes("This slide is their teacher's own");
    return /wrong/i.test(said)
      ? { work: "The stand-in was told that it's wrong.", verdict: "wrong", where: "slide", reply: "The stand-in says: you found a mistake. In salt water, the water moves out of the cell.", fix: own ? "Turn the arrow round." : "" }
      : { work: "The stand-in was told to look again.", verdict: "holds", where: "", reply: "The stand-in says: this holds. With the model back, he would show you why, step by step.", fix: "" };
  },
};
