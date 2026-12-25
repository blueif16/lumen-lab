// Formulas as real programs draw them: papers written in TeX, web pages with KaTeX, and browsers that set MathML. The
// places are taken from such files, and the documents are made here.
import "./setup";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { at, makePdf } from "../fixtures/make-pdf";

const { readPdf } = await import("../../lib/ingest/pdf");
const { inReadingOrder, toLines } = await import("../../lib/ingest/lines");
type Piece = Parameters<typeof toLines>[0][number];
type On = NonNullable<Parameters<typeof toLines>[4]>;

beforeEach(() => {
  for (const m of ["log", "warn"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

const piece = (str: string, x: number, y: number, size = 10, width = [...str].length * size * 0.5, more: Partial<Piece> = {}): Piece => ({ str, x, y, size, width, bold: false, eol: false, ...more });
const tall = (str: string, x: number, y: number, width = 14): Piece => piece(str, x, y, 10, width, { tall: true, math: true });
/** What the pieces read as, and how many parts of formulas came apart. */
function lines(pieces: Piece[], on: On = {}) {
  const formulas = { stacked: 0, scraps: 0, apart: 0 };
  return { text: toLines(pieces, 1, 842, formulas, on).map((l) => l.text), apart: formulas.apart };
}
const bar = (x: number, end: number, y: number) => ({ x, end, y, top: y + 0.5 });

const read = (...ops: string[]) => readPdf(makePdf({ pages: [[{ kind: "draw", ops: ops.join("\n") }]] }));
const BODY = at(72, 200, "This sentence stands at the foot of the page and is as long as body text is.");
const first = async (...ops: string[]) => (await read(...ops, BODY)).blocks[0].text;
/** The bar of a fraction the way many papers have it: one black dot, stretched. */
const dot = (x: number, y: number, width: number) => `q ${width} 0 0 0.5 ${x} ${y} cm BI /W 1 /H 1 /IM true /BPC 1 ID \u0001 EI Q`;

describe("accents", () => {
  it("puts one onto its letter, drawn before it as in TeX or after it as on a web page", () => {
    expect(lines([piece("so ", 72, 700), piece("¯", 87, 700), piece("x", 87, 700), piece(" = 2", 92, 700)]).text).toEqual(["so x̄ = 2"]);
    expect(lines([piece("so ", 72, 700), piece("x", 87, 700), piece("ˉ", 87.5, 700), piece(" = 2", 92, 700)]).text).toEqual(["so x̄ = 2"]);
    expect(lines([piece("by Schr¨odinger", 72, 700)]).text).toEqual(["by Schrödinger"]);
  });

  it.each(["2ˆn is a power", "at uni.example/˜ada/notes", "cafe\u0301 and x\u0302y"])("leaves alone what is no accent before a letter: %s", (text) => {
    expect(lines([piece(text, 72, 700)]).text).toEqual([text]);
  });
});

it("reads ≠ and ∉, which are drawn as a sign and a stroke through it", () => {
  // TeX draws the stroke first, a browser that prints KaTeX draws a stroke of its own after the sign.
  expect(lines([piece("i ", 72, 700), piece("\u0338", 82, 700, 10, 0), piece("= j", 82, 700, 10, 18)]).text).toEqual(["i ≠ j"]);
  expect(lines([piece("i ", 72, 700), piece("=", 82, 700, 10, 8), piece("\ue020", 82, 700, 10, 8), piece(" j", 90, 700)]).text).toEqual(["i ≠ j"]);
  expect(lines([piece("x ", 72, 700), piece("/", 83, 700, 10, 5), piece("∈", 82, 700, 10, 7), piece(" A", 89, 700)]).text).toEqual(["x ∉ A"]);
  expect(lines([piece("1", 72, 700), piece("/", 77, 700), piece("= 2", 82, 700)]).text).toEqual(["1/= 2"]);
});

describe("roots", () => {
  it("goes around a fraction", () => {
    const at = [piece("T = 2π", 72, 700, 10, 30), piece("√", 102, 704, 10, 6), piece("l", 109.5, 704, 10, 3), piece("g", 108.5, 694, 10, 5), piece("holds", 117, 700)];
    expect(lines(at, { bars: [bar(108, 114, 713), bar(108.5, 113.5, 701)] }).text).toEqual(["T = 2π√(l/g) holds"]);
  });

  it("keeps its size as part of a fraction, and its height where the browser sets the sign higher", () => {
    const root = [piece("γ =", 72, 700, 10, 14), piece("1", 100, 706), piece("√1 −", 90, 692, 10, 18), piece("v", 111, 689.5), piece("2", 116, 694, 7, 3.5)];
    expect(lines(root, { bars: [bar(89, 121, 703), bar(96, 121, 700.5)] })).toEqual({ text: ["γ = 1/√(1 − v^2)"], apart: 0 });
  });

  it("takes in the sum under it, and nothing of the next line", () => {
    const sum = [piece("s =", 72, 700), tall("√", 90, 716, 10), tall("∑", 100, 709), piece("i=1", 101, 692, 7, 10), piece("x", 116, 700), piece("i", 121, 698.5, 7), piece("and this is the next line", 72, 676)];
    expect(lines(sum, { bars: [bar(100, 126, 716)] }).text).toEqual(["s = √(∑_{i=1} x_i)", "and this is the next line"]);
  });

  it("ends where its bar ends, also within a piece of text", () => {
    expect(lines([piece("√", 72, 700, 10, 8), piece("hF", 80, 700, 10, 12)], { bars: [bar(80, 86, 710)] }).text).toEqual(["√hF"]);
    expect(lines([piece("√", 72, 700, 10, 8), piece("a+bF", 80, 700, 10, 20)], { bars: [bar(80, 95, 710)] }).text).toEqual(["√(a+b)F"]);
  });

  it("is found where KaTeX draws it, as one shape that goes on far beyond the page and is cut off", async () => {
    // The clip is as wide as the root. The sign is a path, and its bar runs 40 000 points to the right.
    const root = "q 90 696 40 18 re W n 90 704 m 92 706 l 95 697 l 99 712.5 l 40000 712.5 l 40000 713.5 l 98 713.5 l 95 700 l 91.5 705 l h f Q";
    const doc = await read(at(72, 700, "d ="), root, at(100, 700, "x + y"), at(140, 700, "so"), BODY);
    expect([doc.blocks[0].text, doc.look]).toEqual(["d = √(x + y) so", []]);
  });
});

describe("fractions", () => {
  it("sees the bars that a paper draws as one stretched dot", async () => {
    expect(await first(at(72, 700, "y ="), at(93, 704, "1", 7), dot(92, 702.8, 6), at(93, 696, "2", 7), at(100, 700, "x is so"))).toBe("y = 1/2 x is so");
  });

  it("begins a line with one that is set larger than the text above it", () => {
    const at = [piece("The lens says this, as everybody knows.", 72, 720), piece("1", 100, 700, 14, 7), piece("f", 101, 685, 14, 5), piece("= 2", 112, 693, 14, 20)];
    expect(lines(at, { bars: [bar(100, 107, 696.5)] })).toEqual({ text: ["The lens says this, as everybody knows.", "1/f = 2"], apart: 0 });
  });

  it("puts brackets around 2T below the bar: n/2T could be half of n, times T", () => {
    expect(lines([piece("F =", 72, 700), piece("n", 92, 706), piece("2T", 90, 693), piece("holds", 105, 700)], { bars: [bar(89, 101, 703)] }).text).toEqual(["F = n/(2T) holds"]);
  });

  it("hangs a power on the bracket around one, which is drawn larger", () => {
    const at = [piece("N (", 72, 700, 10, 14), piece("1", 86, 706), piece("2", 86, 693), piece(")", 91, 700, 10, 4), piece("t/T", 95, 708.6, 7, 10)];
    expect(lines(at, { bars: [bar(86, 91, 703)] })).toEqual({ text: ["N (1/2)^{t/T}"], apart: 0 });
  });
});

describe("sums", () => {
  const sum = (x: number, y = 700) => [piece("d", x + 5, y + 12, 7, 4), tall("∑", x, y + 9), piece("i=1", x + 1, y - 11, 7, 10)];

  it("leaves the power before one where it is, beside the limit that is drawn after it", () => {
    expect(lines([piece("(1 − γ)", 72, 700, 10, 31), piece("2", 103, 703.5, 7, 3.5), ...sum(108), piece("g", 124, 700)]).text).toEqual(["(1 − γ)^2 ∑^d_{i=1} g"]);
  });

  it("begins a line with one, at the height of the text after it", () => {
    expect(lines([...sum(72), piece("g + h", 88, 700)])).toEqual({ text: ["∑^d_{i=1} g + h"], apart: 0 });
  });

  it("doesn't make a page doubtful because of the lines of text around it", () => {
    const at = [piece("so the bound of it grows with ", 72, 700, 10, 130), tall("√", 202, 707, 8), piece("n and never goes down by itself.", 210, 700, 10, 150), piece("where x = 1 is the size of the first one of the steps we take, as before", 90, 688, 10, 260)];
    expect(lines(at).apart).toBe(0);
  });
});

it("hangs an index on its letter that is lowered only a little under a power", () => {
  expect(lines([piece("l", 72, 700, 10, 3), piece("3/2", 75, 704, 7, 9), piece("p", 75, 699.2, 7, 4), piece("is so", 88, 700)]).text).toEqual(["l^{3/2}_p is so"]);
});

it("begins each line with the letter of its footnote, however close they stand", () => {
  const note = (mark: string, text: string, y: number) => [piece(mark, 65, y + 4.5, 6.4, 3.3), piece(text, 68.5, y, 9.5, 86)];
  expect(lines([...note("a", "Died in April.", 645), ...note("b", "Died in May.", 634), ...note("c", "Died in March.", 623)]).text).toEqual(["^aDied in April.", "^bDied in May.", "^cDied in March."]);
});

it("reads the words beside a large number as words, and not as its power", () => {
  expect(lines([piece("42%", 72, 700, 28, 50), piece("of all visitors came", 124, 712, 9, 80), piece("from abroad", 124, 700, 9, 50)]).text.join(" ")).not.toMatch(/[\^_]/);
});

it("keeps the number of an equation beside it", () => {
  const row = (y: number, letter: string, n: string) => [piece(`${letter} + the sum of all the things that go on at the same time = 1`, 100, y, 10, 260), piece(n, 480, y, 10, 14)];
  const { text } = lines([...row(700, "a", "(1)"), ...row(670, "b", "(2)"), ...row(640, "c", "(3)"), ...row(610, "d", "(4)")]);
  expect(text.join("\n")).toMatch(/^a .* \| \(1\)\nb .* \| \(2\)/);
});

it.each(["the sum ð1 þ xÞ is small", "of ffiffiffiffiffi 2 and more"])("counts a page as doubtful where the font has no names for the signs: %s", (text) => {
  expect(lines([piece(text, 72, 700)]).apart).toBeGreaterThan(0);
  // Icelandic has the letter too, but within its words.
  expect(lines([piece("Það var góður staður í síðasta sinn", 72, 700)]).apart).toBe(0);
});

describe("a formula on a line of its own that a browser has drawn after the text", () => {
  const PROSE = "How long a swing takes depends on how long the thread is, and not on the weight of what hangs on it.";
  const line = (text: string, y: number, x: number, end: number, more = {}) => ({ text, y, x, end, size: 12, bold: false, page: 1, pageHeight: 842, ...more });

  it("goes between the lines it stands between, also where these are too short to reach under it", () => {
    const drawn = [line(PROSE, 700, 72, 520), line("So we write", 680, 72, 140), line("and this holds here.", 620, 72, 180), line(PROSE, 600, 72, 520), line("T = 2π√(l/g)", 650, 270, 330, { formula: true, size: 14 })];
    expect(inReadingOrder(drawn).map((l) => l.text)).toEqual([PROSE, "So we write", "T = 2π√(l/g)", "and this holds here.", PROSE]);
  });

  it("begins the second column where the page has two, also beside a gap in the first", () => {
    const column = (x: number, y: number, n: number, more = {}) => Array.from({ length: n }, (_, i) => line(`${x}-${y - i * 14}`, y - i * 14, x, x + 200, more));
    const drawn = [line("A title over both", 760, 72, 520), ...column(72, 730, 2), ...column(72, 680, 4), line("y = 2x", 698, 300, 360, { formula: true }), ...column(300, 684, 3)];
    expect(inReadingOrder(drawn)).toEqual(drawn);
  });

  it("isn't a heading, though it is set larger, and a heading with a formula in it still is", async () => {
    const doc = await read(at(72, 740, "Why V = RI holds in wires", 16), at(72, 700, PROSE.slice(0, 80)), at(260, 670, "E = mgh", 14), at(72, 640, "and this holds here."), at(260, 610, "pV = nRT", 14), BODY);
    expect([doc.title, ...doc.blocks.filter((b) => b.kind === "heading").map((b) => b.text)]).toEqual(["Why V = RI holds in wires"]);
  });
});
