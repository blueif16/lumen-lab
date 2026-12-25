// The widget kind "steps": the judge of typed answers (by meaning, with a parser of our own), what became of each piece from one
// line to the next, and what the schema sends back. All of it is the frame's own code (public/widget-frame/steps.js).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkWidget, offersOf } from "../../lib/widgets";
import { asks, steps, stepsLogic as S, type AskedGap } from "../../lib/widgets/kinds/steps";

/** The gap of a line, as the frame judges it. */
const gapOf = (line: string, more: Partial<AskedGap> = {}): AskedGap => ({ ...S.gapsOf(line)[0], ...more });
/** "right", or why not: "miss:sign", "nudge:workout", "known:0". */
function verdict(line: string, typed: string, more: Partial<AskedGap> = {}): string {
  const v = S.judge(gapOf(line, more), typed);
  if (!v) return "nothing";
  if (v.right) return "right";
  return v.known !== undefined ? `known:${v.known}` : `${v.miss ? "miss" : "nudge"}:${v.say}`;
}

/** The gaps of a line, all answered at once. */
const all = (line: string, ...typed: string[]) =>
  S.judgeAll(S.gapsOf(line), typed).map((v) => (!v ? "nothing" : v.right ? "right" : `${v.miss ? "miss" : "nudge"}:${v.say}`));

describe("gaps in a line", () => {
  it("are found in maths, code and words, with what stands round them", () => {
    expect(S.gapsOf("So $x = [[4]]\\,\\text{m}$ and `i = [[2]]` are [[both right]].")).toMatchObject([
      { answer: "4", where: "maths", before: "x = " }, { answer: "2", where: "code" }, { answer: "both right", where: "words", after: "." },
    ]);
  });
  it("a list of lists and an index are no gaps", () => {
    expect(S.gapsOf("`m = [[1, 2], [3, 4]]`")).toEqual([]);
    expect(S.gapsOf("`x = [[a[0]]]`")).toMatchObject([{ answer: "a[0]" }]);
  });
});

describe("a number", () => {
  const line = "$t = [[7]]$";
  it.each(["7", " 7 ", "7.0", "７", "= 7", "t = 7", "t=7"])("%s is right", (typed) => expect(verdict(line, typed)).toBe("right"));
  it("that isn't worked out yet is no mistake", () => {
    expect(verdict(line, "21/3")).toBe("nudge:workout");
    expect(verdict(line, "9 - 2")).toBe("nudge:workout");
  });
  it("says what is off", () => {
    expect(verdict(line, "-7")).toBe("miss:sign");
    expect(verdict(line, "70")).toBe("miss:point");
    expect(verdict(line, "9")).toBe("miss:big");
    expect(verdict(line, "6")).toBe("miss:small");
  });
  it("typed as a letter or a word was never an answer, so it's no mistake", () => {
    expect(verdict(line, "x")).toBe("nudge:number");
    expect(verdict(line, "seven")).toBe("nudge:number");
    expect(verdict(line, "t < 7")).not.toBe("right");
  });
  it("that can't be read is no mistake either", () => {
    expect(verdict(line, "(7")).toBe("nudge:read");
    expect(verdict(line, "7)")).toBe("nudge:read");
    expect(verdict(line, "7 +")).toBe("nudge:read");
    expect(verdict(line, "7 ? 2")).toBe("nudge:read");
    expect(verdict(line, "  ")).toBe("nothing");
  });
  it("counts within the places it is written with", () => {
    expect(verdict("$g \\approx [[9.81]]$", "9.807")).toBe("right");
    expect(verdict("$g \\approx [[9.81]]$", "9.8")).toBe("nudge:decimals");
    expect(verdict("$g \\approx [[9.81]]$", "9.6")).toBe("miss:small");
    expect(verdict("$n \\approx [[58]]$", "58.2")).toBe("right");
    expect(verdict("$n = [[58]]$", "58.2")).toBe("miss:big");
    expect(verdict("$n = [[0.5]]$", "0.46")).toBe("nudge:decimals");
    expect(verdict("$n = [[0.5]]$", "0.4")).toBe("miss:small");
    expect(verdict("$p \\approx [[0.33]]$", "1/3")).toBe("right");
    expect(verdict("$p \\approx [[0.33]]$", "0")).toMatch(/^miss/);
    expect(verdict("$p = [[\\frac{1}{3}]]$", "0.33")).toBe("nudge:rounded");
  });
  it("very small and very large is held to its own size", () => {
    const [h, e] = ["$h = [[6.6 \\cdot 10^{-34}]]$", "$e = [[1.6 \\cdot 10^{-19}]]$"];
    for (const typed of ["6.6*10^-34", "6.6e-34", "6,6 · 10^(-34)", "6.6x10^-34"]) expect(verdict(h, typed)).toBe("right");
    expect(verdict(h, "0")).toMatch(/^miss/);
    expect(verdict(e, "9.1*10^-31")).toMatch(/^miss/);
    expect(verdict("$c = [[3 \\cdot 10^8]]$", "300000000")).toBe("right");
    expect(verdict("$n = [[268435456]]$", "268435457")).toBe("miss:big");
  });
  it("mixed numbers are what they are on paper", () => {
    for (const typed of ["3 1/2", "3.5", "7/2"]) expect(verdict("$n = [[3\\frac{1}{2}]]$", typed)).toBe("right");
    expect(verdict("$n = [[3\\frac{1}{2}]]$", "3/2")).toMatch(/^miss/);
  });
  it("12.000 is twelve thousand to one and twelve to another: neither is called wrong", () => {
    expect(verdict("$n = [[12.000]]$", "12000")).toBe("right");
    expect(verdict("$n = [[12.000]]$", "12")).toBe("right");
    expect(verdict("$n = [[0{,}125]]$", "0.125")).toBe("right");
    expect(verdict("$n = [[0{,}125]]$", "125")).toMatch(/^miss/);
  });
  it("may have a decimal comma, thousands, a unit and a fraction", () => {
    expect(verdict("$l = [[1.5]]$", "1,5")).toBe("right");
    expect(verdict("$l = [[1{,}5]]$", "1.5")).toBe("right");
    expect(verdict("$n = [[12\\,000]]$", "12,000")).toBe("right");
    expect(verdict("$n = [[12000]]$", "12 000")).toBe("right");
    expect(verdict("$s = [[40]]\\,\\text{m}$", "40 m")).toBe("right");
    expect(verdict("$p = [[\\frac{3}{4}]]$", "0.75")).toBe("right");
    expect(verdict("$p = [[\\frac{3}{4}]]$", "3/4")).toBe("right");
    expect(verdict("$p = [[0.5]]$", "1/2")).toBe("right");
    expect(verdict("$p = [[25\\%]]$", "1/4")).toBe("right");
    expect(verdict("$p = [[25]]\\,\\%$", "25%")).toBe("right");
  });
  it("a sign or a unit in the wrong place is said, not counted", () => {
    expect(verdict("$p = [[12.5\\%]]$", "12.5")).toBe("nudge:mark");
    expect(verdict("$p = [[12.5\\%]]$", "8%")).toBe("miss:small");
    expect(verdict("$n = [[58]]$", "58%")).toBe("nudge:unit");
    expect(verdict("$v = [[20]]\\,\\text{m/s}$", "20 m/s")).toBe("right");
    expect(verdict("$v = [[20]]\\,\\text{m/s}$", "20 km")).toMatch(/^nudge|^miss/);
  });
  it("may be typed into words and code as well", () => {
    expect(verdict("There are [[12]] apples.", "12")).toBe("right");
    expect(verdict("There are [[12]] apples.", "13")).toBe("miss:big");
    expect(verdict("`total = [[9]], n = 5`", "9")).toBe("right");
  });
});

describe("an expression", () => {
  const above = "3(x + 1)";
  it.each(["2x+2", "2*x + 2", "2 + 2x", "2(x+1)", "2·(1+x)", "(4x+4)/2", "2X+2"])("%s is 2x + 2", (typed) =>
    expect(verdict("$[[2x + 2]] = 8$", typed)).toBe("right"));
  it("with like terms still apart is right so far", () => {
    expect(verdict("$[[2x + 2]] = 8$", "x + x + 2")).toBe("nudge:workout");
    expect(verdict("$[[2x]]$", "4x - 2x")).toBe("nudge:workout");
  });
  it("may name what it is", () => {
    expect(verdict("$y = [[2x + 1]]$", "y = 2x + 1")).toBe("right");
    expect(verdict("$y = [[2x + 1]]$", "y = 2x + 2")).toMatch(/^miss/);
  });
  it("must be written the way it's asked when the form is the point", () => {
    expect(verdict("$[[2x + 2]] = 8$", "2(x+1)", { exact: true })).toBe("nudge:form");
    expect(verdict("$[[2x + 2]] = 8$", "2 + x*2", { exact: true })).toBe("right");
    expect(verdict("$[[2(x + 1)]]$", "(x+1)*2", { exact: true })).toBe("right");
  });
  it("copied from the line above isn't a step", () => expect(verdict("$[[3x + 3]] = 9$", "3(x+1)", { above: `${above} = 9` })).toBe("nudge:above"));
  it("that is wrong comes with a place to try it", () => {
    const v = S.judge(gapOf("$[[2x + 2]]$"), "2x + 1");
    expect(v).toMatchObject({ right: false, miss: true, say: "differs", what: [{ x: 2 }, 5, 6] });
    expect(verdict("$[[2x + 2]]$", "-2x-2")).toBe("miss:sign");
    expect(verdict("$[[2x + 2]]$", "2y + 2")).toBe("miss:unknown");
  });
  it("reads powers, roots, fractions, functions and names", () => {
    expect(verdict("$[[\\frac{v^2}{2a}]]$", "v^2/(2a)")).toBe("right");
    expect(verdict("$[[\\frac{v^2}{2a}]]$", "v²/2a")).toBe("right");
    expect(verdict("$[[\\frac{1}{2}x]]$", "1/2x")).toBe("right");
    expect(verdict("$[[\\sqrt{x^2 + 1}]]$", "sqrt(1+x**2)")).toBe("right");
    expect(verdict("$[[\\sqrt{x^2}]]$", "x")).toMatch(/^miss/);
    expect(verdict("$[[\\sin^2 x]]$", "1 - cos(x)^2")).toBe("right");
    expect(verdict("$[[2\\pi r]]$", "2 pi r")).toBe("right");
    expect(verdict("$[[v_0 t]]$", "v0*t")).toBe("right");
    expect(verdict("$[[v_{\\text{max}} \\cdot t]]$", "vmax t")).toBe("right");
    expect(verdict("$[[\\ln x]]$", "ln(x)")).toBe("right");
    expect(verdict("$[[e^{2x}]]$", "(e^x)^2")).toBe("right");
    expect(verdict("$[[|x|]]$", "abs(x)")).toBe("right");
    expect(verdict("$[[-x^2]]$", "(-x)^2")).toBe("miss:sign");
    expect(verdict("$[[n!]]$", "n*(n-1)!")).toBe("right");
  });
  it("never runs what was typed", () => {
    expect(verdict("$[[2x]]$", "alert(1)")).toMatch(/^miss|^nudge/);
    expect(verdict("$[[2x]]$", "constructor")).toMatch(/^miss|^nudge/);
    expect(verdict("$[[2x]]$", `${"(".repeat(50)}x`)).toBe("nudge:read");
  });
});

describe("an equation or inequality", () => {
  it.each(["x = 4", "4 = x", "x=4.0", "4"])("%s is x = 4", (typed) => expect(verdict("$[[x = 4]]$", typed)).toBe("right"));
  it("that is true but not there yet is no mistake", () => {
    expect(verdict("$[[x = 4]]$", "2x = 8")).toBe("nudge:alone");
    expect(verdict("$[[x = 4]]$", "x = 8/2")).toBe("nudge:workout");
    expect(verdict("$[[2x = 8]]$", "2x")).toBe("nudge:sides");
  });
  it("counts whichever way it is written", () => {
    expect(verdict("$[[2x + 6 = 14]]$", "2x = 8")).toBe("right");
    expect(verdict("$[[2x + 6 = 14]]$", "2x = 14 - 6")).toBe("nudge:workout");
    expect(verdict("$[[x < 4]]$", "4 > x")).toBe("right");
    expect(verdict("$[[-x < 4]]$", "x > -4")).toBe("right");
    expect(verdict("$[[y = 2x + 1]]$", "2x + 1 = y")).toBe("right");
  });
  it("that is wrong says which part of it is", () => {
    expect(verdict("$[[x = 4]]$", "x = 5")).toBe("miss:big");
    expect(verdict("$[[-x < 4]]$", "x < -4")).toMatch(/^miss/);
    expect(verdict("$[[x < 4]]$", "x > 4")).toBe("miss:way");
    expect(verdict("$[[2x + 6 = 14]]$", "2x + 6 = 15")).toBe("miss:half");
    expect(verdict("$[[x^2 = 9]]$", "x = 3")).toBe("miss:lost");
  });
});

describe("several answers", () => {
  it("in one gap come in any order, and a missing one is asked for", () => {
    const line = "$x_{1,2} = [[2, 3]]$";
    for (const typed of ["2, 3", "3; 2", "x = 2 or x = 3", "{2, 3}"]) expect(verdict(line, typed)).toBe("right");
    expect(verdict(line, "3")).toBe("nudge:more");
    expect(verdict(line, "2, 4")).toMatch(/^miss/);
  });
  it("a point keeps its order", () => {
    for (const typed of ["(2, 5)", "2, 5", "(2|5)"]) expect(verdict("$S = [[(2, 5)]]$", typed)).toBe("right");
    expect(verdict("$S = [[(2, 5)]]$", "(5, 2)")).toBe("miss:order");
  });
  it("in gaps that ask for the same thing may stand in either", () => {
    expect(all("$x = [[2]]$ or $x = [[3]]$", "3", "2")).toEqual(["right", "right"]);
    expect(all("$(x + [[2]])(x + [[3]])$", "3", "2")).toEqual(["right", "right"]);
    // One is right wherever it stands, and the other is held against the one that is left.
    expect(all("$x = [[2]]$ or $x = [[3]]$", "3", "4")).toEqual(["right", "miss:big"]);
    expect(all("$x = [[2]]$ or $x = [[3]]$", "2", "2")).toEqual(["right", "miss:small"]);
  });
  it("in each other's places elsewhere are told so", () => {
    expect(all("$x_1 = [[2]], x_2 = [[3]]$", "3", "2")).toEqual(["nudge:swapped", "nudge:swapped"]);
    expect(all("$[[4]]p + [[12]] = 48$", "12", "4")).toEqual(["nudge:swapped", "nudge:swapped"]);
    expect(all("Ich [[habe]] es [[gesehen]].", "gesehen", "habe")).toEqual(["nudge:swapped", "nudge:swapped"]);
  });
});

describe("logic", () => {
  const line = "$[[\\neg p \\lor \\neg q]]$";
  it.each(["not p or not q", "!p || !q", "~q | ~p", "¬p ∨ ¬q", "-p v -q", "not (p and q)", "p -> not q"])("%s says the same", (typed) => expect(verdict(line, typed)).toBe("right"));
  it("that says something else comes with the case that shows it", () =>
    expect(S.judge(gapOf(line), "not p and not q")).toMatchObject({ miss: true, say: "truth", what: [{ p: false, q: true }, false, true] }));
  it("says which sign it can't read", () => expect(S.judge(gapOf(line), "5")).toMatchObject({ miss: false, say: "read", what: ["odd", "5"] }));
});

describe("words, formulas and code", () => {
  it("words don't mind capitals, spaces or a full stop, and may have several right answers", () => {
    const line = "The bread [[was eaten|got eaten]] by the birds.";
    for (const typed of ["was eaten", " Was  eaten.", "got eaten"]) expect(verdict(line, typed)).toBe("right");
    expect(verdict(line, "was eating")).toBe("miss:other");
    expect(verdict(line, "was eatn")).toBe("nudge:spelling");
  });
  it("umlauts may be spelled out, accents are pointed out", () => {
    expect(verdict("Das ist [[größer]].", "groesser")).toBe("right");
    expect(verdict("Das ist [[größer]].", "grosser")).toBe("nudge:accents");
    expect(verdict("Il a [[mangé]].", "mange")).toBe("nudge:accents");
    expect(verdict("Ma [[sœur]] rit.", "soeur")).toBe("nudge:accents");
    expect(verdict("他[[把门]]关上了。", "把门")).toBe("right");
  });
  it("a formula is as it is written, capitals and all", () => {
    expect(verdict("$2\\mathrm{H_2} + \\mathrm{O_2} \\to 2[[\\mathrm{H_2O}]]$", "H2O")).toBe("right");
    expect(verdict("$2\\mathrm{H_2} + \\mathrm{O_2} \\to 2[[\\mathrm{H_2O}]]$", "h2o")).toBe("nudge:capitals");
    expect(verdict("$[[\\mathrm{Co}]]$", "CO")).toBe("nudge:capitals");
    expect(verdict("$[[2]]\\mathrm{H_2O}$", "2")).toBe("right");
  });
  it("code is as it is written, spaces aside", () => {
    expect(verdict("`x = [[a[i + 1]]]`", "a[i+1]")).toBe("right");
    expect(verdict("`x = [['b']]`", '"b"')).toBe("right");
    expect(verdict("`x = [[True]]`", "true")).toBe("nudge:capitals");
    expect(verdict("`x = [['a b']]`", "'ab'")).not.toBe("right");
  });
});

describe("a mistake the lesson knows", () => {
  const wrong = [{ answer: "$11$", why: "That adds." }, { answer: "t = 27", why: "That is all of it." }];
  it("is known by its meaning", () => {
    expect(verdict("$t = [[7]]$", "11", { wrong })).toBe("known:0");
    expect(verdict("$t = [[7]]$", "9 + 2", { wrong })).toBe("known:0");
    expect(verdict("$[[t = 7]]$", "27 = t", { wrong })).toBe("known:1");
    expect(verdict("$t = [[7]]$", "12", { wrong })).toBe("miss:big");
    expect(verdict("$t = [[7]]$", "7", { wrong })).toBe("right");
  });
});

describe("what a gap can hold", () => {
  const kind = (line: string) => S.gapKind(S.gapsOf(line)[0])?.kind ?? null;
  it("is told apart by its answer", () => {
    expect(["$[[4]]$", "$[[4x]]$", "$[[x = 4]]$", "$[[p \\land q]]$", "$[[\\mathrm{NaCl}]]$", "`[[i]]`", "[[a word]]"].map(kind))
      .toEqual(["number", "expression", "relation", "logic", "formula", "code", "words"]);
  });
  it("is nothing that can't be typed", () => {
    for (const line of ["$[[\\int_0^1 x\\,dx]]$", "$[[\\begin{pmatrix}1\\\\2\\end{pmatrix}]]$", "$[[\\sum_{k=1}^n k]]$"]) expect(kind(line)).toBeNull();
  });
  it("shows how it is read once that isn't plain to see", () => {
    expect(S.readAs(gapOf("$[[\\frac{v^2}{2a}]]$"), "v^2/2a")).toBe("\\frac{v^{2}}{2a}");
    expect(S.readAs(gapOf("$[[x = 4]]$"), "x = 4")).toBeNull();
    expect(S.readAs(gapOf("$[[2x]]$"), "2(x")).toBeNull();
  });
});

describe("from one line to the next", () => {
  const keys = (tex: string) => {
    const out: string[] = [];
    S.eachPiece(tex, (t, key) => (out.push(key), t));
    return out;
  };
  const words = (s: string) => s.toLowerCase().split(" ");
  const moved = (a: string[], b: string[]) => S.follow(a, b).moved.map(([i, j]) => `${a[i]}@${i}>${j}`);

  it("a term that goes to the other side has moved", () => {
    const [a, b] = [keys("x + 2 = 6"), keys("x = 6 - 2")];
    expect(moved(a, b)).toEqual(["2@2>4"]);
    expect(S.follow(a, b).kept.map(([i]) => a[i])).toEqual(["x", "=", "6"]);
  });
  it("the two sides changing places keeps the equals sign", () => {
    const [a, b] = [keys("v^2 = 2as"), keys("s = \\frac{v^2}{2a}")];
    expect(S.follow(a, b).kept.map(([i]) => a[i]).sort()).toEqual(["2", "2", "=", "a", "v"]);
    expect(moved(a, b)).toEqual(["s@5>0"]);
  });
  it("of two equal pieces, the one beside its old neighbour is the one that stayed", () => {
    const [a, b] = [keys("\\neg r \\lor w"), keys("\\neg (\\neg r \\lor w)")];
    expect(S.follow(a, b).fresh.map((x) => x.j)).toEqual([0, 1, 6]);
    expect(S.follow(b, a).gone.map((x) => x.i)).toEqual([0, 1, 6]);
  });
  it("a value that changes hasn't come from the same number elsewhere", () =>
    expect(moved(["i", "=", "2", ",", "t", "=", "3"], ["i", "=", "3", ",", "t", "=", "6"])).toEqual([]));
  it("words move too", () => expect(moved(words("The cat chased the mouse"), words("The mouse was chased by the cat"))).toEqual(["cat@1>6", "mouse@4>1"]));
  it("a name keeps its index", () => {
    expect(keys("v_0 t + x_{1,2}")).toEqual(["v_0", "t", "+", "x_1,2"]);
    expect(keys("x_1^2")).toEqual(["x", "1", "2"]);
  });
  it("two lines with nothing in common are just two lines", () => {
    expect(S.follow(keys("a + b"), keys("7 - 3c")).alike).toBe(false);
    expect(S.follow(["a"], []).alike).toBe(false);
  });
  it("reads TeX into pieces without losing any of it", () => {
    for (const tex of ["\\frac{a_1}{b^{2}} + \\sqrt[3]{x}", "\\left( \\frac{1}{2} \\right)^2", "\\sum_{k=1}^{n} k \\le 12{,}5", "\\cancel{3}x \\cdot \\text{two words}", "50\\% \\text{ of } f'(x)"]) {
      expect(S.eachPiece(tex, (t) => t).replace(/[\s{}]/g, "")).toBe(tex.replace(/[\s{}]/g, ""));
    }
    expect(keys("\\mathrm{2H_2 + O_2 \\to 2H_2O}")).toEqual(["2", "H_2", "+", "O_2", "\\to", "2", "H_2O"]);
  });
});

/* ---------- the schema ---------- */

const line = (more: object) => ({ do: "Take 2 from both sides", line: "$x = [[4]]$", hint: "Undo the + 2.", ...more });
const spec = (lines: object[], more: object = {}) => ({ kind: "steps", title: "T", data: { problem: "Solve it.", lines: [{ line: "$x + 2 = 6$" }, ...lines], ...more }, marks: [] });
function issues(value: unknown): string {
  const check = checkWidget(value);
  return check.ok ? "" : check.issues.join("\n");
}

describe("the schema", () => {
  it("takes every fixture, and what it gives back once more", () => {
    const dir = path.join(import.meta.dirname, "fixtures");
    const files = readdirSync(dir).filter((f) => f.startsWith("steps-"));
    expect(files.length).toBeGreaterThan(3);
    for (const f of files) {
      const check = checkWidget(JSON.parse(readFileSync(path.join(dir, f), "utf8")));
      expect(check, f).toMatchObject({ ok: true });
      if (check.ok) expect(checkWidget(check.spec), f).toEqual(check);
    }
  });
  it("takes the guide's own example", () => {
    const json = /```json\n([\s\S]+?)\n```/.exec(steps.guide)![1];
    expect(issues(JSON.parse(json))).toBe("");
  });
  it("knows what a line asks", () => {
    const check = checkWidget(spec([line({}), line({ line: "$x = 4$", wrong: [{ line: "$x = 8$", why: "w" }] }), line({ line: "$x = 4$", wrong: [{ do: "Add 2", why: "w" }] }), line({ line: "$x = 4$" })]));
    expect(check.ok && (check.spec.data as { lines: Parameters<typeof asks>[0][] }).lines.map(asks)).toEqual([null, "fill", "line", "do", null]);
  });
  it("puts a gap round the maths inside it", () => {
    const check = checkWidget(spec([line({ line: "[[$x = 4$]]" })]));
    expect(check.ok && (check.spec.data as { lines: { line: string }[] }).lines[1].line).toBe("$[[x = 4]]$");
  });
  it("puts units beside the gap, so that the number alone is the answer", () => {
    const lineOf = (more: object) => {
      const check = checkWidget(spec([line(more)]));
      if (!check.ok) throw new Error(check.issues.join());
      return (check.spec.data as { lines: { line: string; wrong?: { answer: string }[] }[] }).lines[1];
    };
    expect(lineOf({ line: "$s = [[40\\,\\text{m}]]$", wrong: [{ answer: "50 m", why: "w" }] })).toMatchObject({ line: "$s = [[40]]\\,\\text{m}$", wrong: [{ answer: "50" }] });
    expect(lineOf({ line: "$g = [[9.81\\,\\mathrm{m\\,s^{-2}}]]$" }).line).toBe("$g = [[9.81]]\\,\\mathrm{m\\,s^{-2}}$");
    expect(lineOf({ line: "$[[2\\mathrm{NaCl}]]$" }).line).toBe("$[[2\\mathrm{NaCl}]]$");
    expect(lineOf({ line: "$\\mathrm{C + O_2 \\to [[CO_2]]}$" }).line).toBe("$\\mathrm{C + O_2 \\to }[[\\mathrm{CO_2}]]$");
  });
  it("sends back what nobody could answer, and says how to put it right", () => {
    expect(issues(spec([line({ line: "$x = [[\\int_0^1 t\\,dt]]$" })]))).toMatch(/can't be typed and judged/);
    expect(issues(spec([line({ do: undefined })]))).toMatch(/say in "do"/);
    expect(issues(spec([line({ hint: undefined })]))).toMatch(/needs a "hint" or a "why"/);
    expect(issues(spec([line({ wrong: [{ answer: "8/2 - 0", why: "w" }] })]))).toBe("");
    expect(issues(spec([line({ wrong: [{ answer: "4.0", why: "w" }] })]))).toMatch(/counts as right/);
    expect(issues(spec([line({ line: "$[[2x + 2]]$", exact: true, wrong: [{ answer: "2(x + 1)", why: "w" }] })]))).toBe("");
    expect(issues(spec([line({ wrong: [{ line: "$x = 8$", why: "w" }] })]))).toMatch(/has a gap/);
    expect(issues(spec([line({ line: "$x = 4$", wrong: [{ line: "$x=4$", why: "w" }] })]))).toMatch(/same as the right one/);
    expect(issues(spec([line({ line: "$x = 4$", wrong: [{ line: "$x = 8$", why: "w" }, { do: "Add 2", why: "w" }] })]))).toMatch(/of one kind/);
    expect(issues(spec([line({ at: 2 })]))).toMatch(/there is none/);
    expect(issues({ ...spec([line({})]), data: { problem: "p", lines: [{ line: "$[[x]] = 2$" }, { line: "$x$", do: "d" }] } })).toMatch(/always given/);
  });
  it("wants the second problem to leave them more", () => {
    const given = { do: "d", line: "$x = 4$" };
    const again = (lines: object[]) => ({ again: { problem: "p", lines: [{ line: "$x + 3 = 6$" }, ...lines] } });
    expect(issues(spec([given, line({})], again([given, given, line({})])))).toMatch(/they do more themselves/);
    expect(issues(spec([given, line({})], again([line({}), line({})])))).toBe("");
  });
  it("offers what he can set, call and point a mark at", () => {
    const check = checkWidget(spec([line({})]));
    if (!check.ok) throw new Error(check.issues.join());
    const offers = offersOf(check.spec);
    expect(offers.settable).toEqual({ problem: { type: "number", min: 1, max: 1 }, line: { type: "number", min: 1, max: 2 } });
    expect(offers.actions).toContain("next");
    expect(offers.marks).toEqual(["done", "stuck"]);
  });
});
