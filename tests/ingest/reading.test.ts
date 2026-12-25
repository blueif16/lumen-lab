// What a PDF's positions say beyond its words: raised and lowered characters, fractions, roots, tables, columns, drawings,
// and the pages that can't be read. The documents are made here.
import "./setup";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { at, makePdf, rule, type PdfItem } from "../fixtures/make-pdf";

const { readPdf } = await import("../../lib/ingest/pdf");
const { toLines, inReadingOrder } = await import("../../lib/ingest/lines");
type Piece = Parameters<typeof toLines>[0][number];
const { fromTheRight, mirrored } = await import("../../lib/ingest/upright");

beforeEach(() => {
  for (const m of ["log", "warn"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

const draw = (...ops: string[]): PdfItem => ({ kind: "draw", ops: ops.join("\n") });
const read = async (...pages: PdfItem[][]) => readPdf(makePdf({ pages }));
const texts = async (...ops: string[]) => (await read([draw(...ops)])).blocks.map((b) => b.text);
/** Text under the case, so that a page has a body size and is no page without text. */
const BODY = at(72, 200, "This sentence stands at the foot of the page and is as long as body text is.");

describe("formulas", () => {
  it("keeps raised and lowered characters as ^ and _", async () => {
    expect((await texts(at(72, 700, "E = mc"), at(107, 705, "2", 7), at(115, 700, "and x"), at(144, 697, "i+1", 7), at(156, 700, "and the 1"), at(202, 705, "st", 7), at(210, 700, "of May"), BODY))[0])
      .toBe("E = mc^2 and x_{i+1} and the 1^{st} of May");
  });

  it("reads two pieces with a bar between them as a fraction, and the entries of a matrix not", async () => {
    const [fraction, ...rest] = await texts(
      at(72, 700, "v ="), at(95, 707, "s + 1"), rule(94, 703, 122, 703), at(105, 692, "t"), at(126, 700, "m"),
      at(72, 600, "M ="), at(100, 608, "1"), at(100, 592, "0"), BODY);
    expect(fraction).toBe("v = (s + 1)/t m");
    expect(rest.join(" ")).not.toContain("/");
  });

  it("puts what stands under a root into the root, also when the sign is drawn with lines", async () => {
    // A root sign from the Symbol font (its code 326 octal) with its bar, and a second one made of strokes.
    const SIGN = String.raw`BT /F3 11 Tf 92 700 Td (\326) Tj ET`;
    const [first, second] = await texts(
      at(72, 700, "a ="), SIGN, rule(98, 709, 118, 709), at(98.5, 700, "2x"),
      at(72, 600, "b ="), "0.6 w 92 603 m 94 598 l S", "0.6 w 94 598 m 98 610 l S", rule(98, 610, 106, 610), at(99, 600, "3"),
      BODY);
    expect(first).toBe("a = √(2x)");
    expect(second).toBe("b = √3");
  });

  it("says which pages lost their formulas", async () => {
    // Three rows of a matrix with nothing that says how they stand.
    const scraps = Array.from({ length: 5 }, (_, i) => at(150 + i * 60, 600 - i * 40, "S", 11, "F3"));
    const doc = await read([draw(BODY)], [draw(...scraps, BODY)]);
    expect(doc.look).toMatchObject([{ page: 2, why: "formulas" }]);
    expect(doc.look[0].bare).toBeUndefined();
  });
});

/** How much smaller a raised or lowered part is than what it hangs on, and whether two on one letter stand over each other. */
const STYLES = { paper: { sizes: [10, 7, 5, 5], up: 0.4, down: 0.2, over: true }, "web page": { sizes: [12, 10, 8.3, 6.9], up: 0.35, down: 0.2, over: false } };

/** Sets a line the way a paper or a web page does, from how it is to be read: "e^{−t/t_1}" → its pieces of text. */
function typeset(text: string, { sizes, up, down, over }: (typeof STYLES)["paper"], y = 700): Piece[] {
  const out: Piece[] = [];
  const level = (s: string, x: number, y: number, depth: number): number => {
    const size = sizes[depth];
    let raised = 0;
    for (const [, sign, group, one, plain] of s.matchAll(/([\^_])(?:\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}|(.))|([^\^_]+)/gu)) {
      if (plain) { out.push({ str: plain, x: x = Math.max(x, raised), y, width: plain.length * size * 0.5, size, bold: false, eol: false }); x += plain.length * size * 0.5; raised = 0; continue; }
      const end = level(group ?? one, over ? x : Math.max(x, raised), y + (sign === "^" ? up : -down) * size, depth + 1);
      raised = Math.max(raised, end);
    }
    return Math.max(x, raised);
  };
  level(text, 72, y, 0);
  return out;
}
const readLines = (pieces: Piece[]) => toLines(pieces, 1, 842).map((l) => l.text);

describe.each(Object.entries(STYLES))("small letters in formulas, set as on a %s", (_, style) => {
  it.each([
    ["an index in a power", "N(t) = N_0·e^{−t/t_1}"],
    ["an index in the middle of a power", "k = A·e^{−E_a/(R·T_2)} holds"],
    ["indices in a power that stands over an index", "Q_{10}^{(T_2−T_1)/10} is a rate"],
    ["a power in a power", "n = 2^{2^k} + 1"],
    ["a power in an index, and an index in an index", "x_{i^2} and x_{n_k} and x"],
    ["both on a letter in a power", "p = e^{−x_i^2} + 1"],
    ["both on one letter", "x_i^2 + y_j^2 = 1"],
    ["ions", "SO_4^{2−} and Fe^{3+} in water"],
    ["isotopes", "from ^{14}C to ^{14}N by decay"],
    ["the mark of a footnote", "This was shown before^3 and again^{12}, twice."],
    ["a logarithm's base", "log_2 8 = 3"],
  ])("reads %s", (_, text) => expect(readLines(typeset(text, style))).toEqual([text]));

  it("puts them back where a browser has drawn them after the text", () => {
    const [first, next] = [typeset("so N = N_0·e^{−t/t_1} holds, and", style), typeset("x_i^2 is a square.", style, 684)];
    const base = (p: Piece) => p.size === style.sizes[0];
    const late = [...first.filter(base), ...next.filter(base), ...[...first, ...next].filter((p) => !base(p))];
    expect(readLines(late).join(" ")).toBe("so N = N_0·e^{−t/t_1} holds, and x_i^2 is a square.");
  });
});

describe("other parts of formulas", () => {
  const piece = (str: string, x: number, y: number, size = 10, more: Partial<Piece> = {}): Piece => ({ str, x, y, size, width: str.length * size * 0.5, bold: false, eol: false, ...more });

  it("hangs its limits on a sum, also the one that is drawn before it", () => {
    expect(readLines([piece("S =", 72, 700), piece("n", 97, 712, 7), piece("∑", 92, 709, 10, { width: 14, tall: true, math: true }), piece("i=1", 94, 688, 7), piece("x", 108, 700), piece("i", 113, 698, 7)]))
      .toEqual(["S = ∑^n_{i=1} x_i"]);
  });

  it("hangs what stands under lim on it", () => {
    expect(readLines([piece("y =", 72, 700), piece("lim", 92, 700), piece("h→0", 94, 692, 7), piece("f(h)", 110, 700)])).toEqual(["y = lim_{h→0} f(h)"]);
  });

  it("writes a prime as one, and not as a power", () => {
    expect(readLines([piece("f", 72, 700), piece("′", 77, 704, 7), piece("(x) = 2x", 81, 700)])).toEqual(["f′(x) = 2x"]);
  });

  it("begins a line with the number of a footnote or of an isotope", () => {
    expect(readLines([piece("1", 72, 704, 7), piece("Measured in May.", 78, 700), piece("14", 72, 664, 7), piece("6", 75.5, 657, 7), piece("C decays.", 80, 660)])).toEqual(["^1 Measured in May.", "^{14}_6C decays."]);
  });

  it.each([["Lead, and this is read", "by all"], ["Lead, read", "by all of the others"]])("takes a cell in small type, set halfway between the two lines beside it, for no part of them: %s", (one, two) => {
    const x = 72 + Math.max(one.length, two.length) * 5 + 2;
    const row = [piece(one, 72, 700, 10, { eol: true }), piece(two, 72, 688.8), piece("lib/a.ts", x, 694.4, 8), piece(", and all", x + 32, 694.4)];
    const formulas = { stacked: 0, scraps: 0, apart: 0 };
    expect(toLines(row, 1, 842, formulas).map((l) => l.text).join(" ")).not.toMatch(/[\^_]/);
    expect(formulas.apart).toBe(0);
  });

  it("reads small fractions by their bar, on the line and in a power", async () => {
    expect((await texts(at(72, 700, "y ="), at(93, 704, "1", 7), rule(92, 702.8, 98, 702.8), at(93, 696, "2", 7), at(100, 700, "x + a"), at(127, 708, "m", 5), rule(126.5, 706.8, 132, 706.8), at(128, 702, "n", 5), at(136, 700, "is so"), BODY))[0])
      .toBe("y = 1/2 x + a^{m/n} is so");
  });

  it("closes a root where it ends, and not in the power that ends there", async () => {
    const SIGN = String.raw`BT /F3 11 Tf 92 700 Td (\326) Tj ET`;
    expect((await texts(at(72, 700, "d ="), SIGN, rule(98, 711, 136, 711), at(98.5, 700, "x + y"), at(125, 704, "2", 7), at(140, 700, "so"), BODY))[0]).toBe("d = √(x + y^2) so");
  });
});

it("takes no formula for a heading because it is set larger than the text", async () => {
  const doc = await read([draw(at(72, 700, "Moving things", 18), at(72, 670, "A thing that moves has energy, and twice the speed is four times the energy."), at(72, 640, "E", 14), at(82, 637, "kin", 9), at(98, 640, "= 1 000 J", 14), at(72, 610, "x = 3 cos a", 14), BODY)]);
  expect(doc.blocks.filter((b) => b.kind === "heading").map((b) => b.text)).toEqual([]);
  expect([doc.title, ...doc.blocks.map((b) => b.text)]).toEqual(expect.arrayContaining(["Moving things", "x = 3 cos a"]));
});

describe("a formula that came apart", () => {
  const PROSE = Array.from({ length: 12 }, (_, i) => at(72, 640 - i * 14, `Line ${i} of the page says something about how long the water takes to cool down.`));

  it("is enough to name its page, when a small part of it stands beside the line and not on it", async () => {
    const doc = await read([draw(at(72, 700, "The number is N = A exp and nothing else, and it is said here."), at(140, 705, "t/T", 7), ...PROSE)], [draw(...PROSE)]);
    expect(doc.look).toMatchObject([{ page: 1, why: "formulas" }]);
  });

  it("doesn't name a page of text with powers, footnotes, a table, a large number with its words, and a raised sign", async () => {
    const doc = await read([draw(
      at(72, 760, "42%", 28), at(134, 772, "of all visitors", 9), at(134, 760, "came from abroad", 9),
      at(72, 720, "The room has 20 m"), at(162, 724, "2", 7), at(168, 720, "and was shown before"), at(273, 724, "3", 7), at(278, 720, ", in May."),
      at(72, 700, "Plan"), at(200, 700, "Price"), at(72, 684, "Basic"), at(200, 684, "9 euros"), at(236, 688, "1", 7),
      at(72, 664, "Bread, 40 min at most"), at(76, 651, "and then it rests", 8),
      ...PROSE.slice(2), at(72, 440, "3", 6), at(76, 437, "See the letter of May.", 8), at(420, 720.5, "*", 9))]);
    expect(doc.look).toEqual([]);
  });
});

describe("tables", () => {
  it("keeps the rows of a table without borders together, cell by cell", async () => {
    const rows = [["Plan", "Customers", "Price"], ["Basic", "120", "9 euros"], ["Family", "45", "19 euros"]];
    expect((await texts(...rows.flatMap((r, i) => r.map((c, k) => at([72, 200, 330][k], 700 - i * 16, c))), BODY))[0])
      .toBe("Plan | Customers | Price\nBasic | 120 | 9 euros\nFamily | 45 | 19 euros");
  });

  it("takes the cells from a table's borders where the text in them stands at different heights", async () => {
    const [xs, ys] = [[72, 200, 300], [720, 680, 640]];
    const borders = [...ys.map((y) => rule(xs[0], y, xs[2], y)), ...xs.map((x) => rule(x, ys[0], x, ys[2]))];
    expect((await texts(...borders,
      at(76, 705, "Heat pump with"), at(76, 692, "wind power"), at(205, 698, "11 g"),
      at(76, 665, "Gas"), at(205, 665, "201 g"), BODY))[0]).toBe("Heat pump with wind power | 11 g\nGas | 201 g");
  });
});

describe("the order of a page", () => {
  const prose = (x: number, y: number, words: string[]) => words.map((w, i) => at(x, y - i * 14, w));
  const LEFT = ["The left column begins here and it", "goes on for a second line, and also", "for a third one, then a fourth that", "ends the first half of the sentence", "without having finished it, because"];
  const RIGHT = ["the rest of it stands at the top of", "the right column. A second sentence", "comes after that one, which is long", "enough to need more than one line,", "and then the page is over."];

  it("reads two columns one after the other, and joins the sentence that goes on in the second", async () => {
    expect((await texts(...prose(72, 700, LEFT), ...prose(320, 700, RIGHT)))[0]).toBe([...LEFT, ...RIGHT].join(" "));
  });

  it("reads them so too when the file draws them line by line across the page", async () => {
    expect((await texts(...LEFT.flatMap((l, i) => [at(72, 700 - i * 14, l), at(320, 700 - i * 14, RIGHT[i])])))[0]).toBe([...LEFT, ...RIGHT].join(" "));
  });

  it("puts headings that are drawn last back over their text", () => {
    const line = (text: string, y: number, size = 10, end = 400) => ({ text, y, x: 72, end, size, bold: false, page: 1, pageHeight: 842 });
    const drawn = [line("first text", 700), line("more of it", 688), line("second text", 640), line("Two", 660, 14, 100), line("One", 720, 14, 100)];
    expect(inReadingOrder(drawn).map((l) => l.text)).toEqual(["One", "first text", "more of it", "Two", "second text"]);
  });

  it("puts no space between Chinese lines", () => {
    const piece = (str: string, y: number) => ({ str, x: 72, y, width: 300, size: 12, bold: false, eol: true });
    expect(toLines([piece("植物白天", 700), piece("也在呼吸。", 684)], 1, 842).map((l) => l.text)).toEqual(["植物白天", "也在呼吸。"]);
  });
});

describe("how a page is held", () => {
  const TEXT = ["The pier is 340 metres long and stands on oak", "posts that were driven into the sand by hand."];
  /** The same text up the side of the sheet, down it, and on its head. */
  const turned = (a: number, b: number, c: number, d: number, x: number, y: number) => TEXT.map((t, i) => `BT /F1 11 Tf ${a} ${b} ${c} ${d} ${x - c * 14 * i} ${y - d * 14 * i} Tm (${t}) Tj ET`).join("\n");

  it.each([["up", turned(0, 1, -1, 0, 200, 100)], ["down", turned(0, -1, 1, 0, 300, 700)], ["on its head", turned(-1, 0, 0, -1, 500, 300)]])("reads a page whose text runs %s", async (_, ops) => {
    const doc = await read([draw(BODY)], [draw(ops)]);
    expect(doc.blocks.filter((b) => b.page === 2).map((b) => b.text)).toEqual([TEXT.join(" ")]);
    expect([doc.look, doc.blank]).toEqual([[], []]);
  });

  it("still leaves out what stands up the side of a page that is upright", async () => {
    expect(await texts(`BT /F1 20 Tf 0 1 -1 0 40 300 Tm (arXiv:1706.03762v7) Tj ET`, BODY)).toEqual(["This sentence stands at the foot of the page and is as long as body text is."]);
  });

  it("reads Arabic from the right, with its numbers and Latin words from the left", () => {
    // Drawn from the left, word by word, as programs do; the first word that is read is stored by the shapes of its letters.
    const word = (str: string, x: number, width = 40) => ({ str, x, y: 700, width, size: 12, bold: false, eol: false });
    const drawn = [word("معلومة", 100), word("R", 160, 10), word("290", 174, 20), word("\ufe8d\ufedf\ufeb4\ufefc\ufee1", 240)];
    expect(fromTheRight(drawn)).toBe(true);
    expect(toLines(mirrored(drawn, 595), 1, 842).map((l) => l.text)).toEqual(["السلام R 290 معلومة"]);
    expect(fromTheRight([{ str: "The word السلام means peace." }])).toBe(false);
  });

  it("gives Thai its signs back, which fonts keep in a place of their own", () => {
    const piece = { str: "น\u0e4d\u0e49าท\uf70bาปี\uf70a", x: 72, y: 700, width: 60, size: 12, bold: false, eol: false };
    expect(toLines([piece], 1, 842)[0].text).toBe("น้ำท้าปี่");
  });

  it("doesn't show a scanned page as a picture of the document because a program has put its words behind it", async () => {
    const doc = await read([{ kind: "scan" }, draw(...Array.from({ length: 8 }, (_, i) => at(72, 700 - i * 14, `${TEXT[0]} ${i}`)))]);
    expect(doc.pictures).toEqual([]);
    expect(doc.look).toEqual([]);
    expect(doc.blocks[0].text).toContain("The pier is 340 metres long");
  });
});

describe("what can't be read", () => {
  it("takes the level of a heading from its number where they look alike, and no label or author for one", async () => {
    const text = (n: number) => ({ kind: "p" as const, text: `Part ${n} says how the model looks at every word of a sentence at once and weighs them.` });
    const label = (size: number) => ({ kind: "draw" as const, ops: at(120, 300, "Input layer", size, "F2") });
    const d = await read(
      [{ kind: "title", text: "Looking at every word" }, { kind: "h2", text: "Ada Winter" }, { kind: "p", text: "Harbour College ada@example.org" }, { kind: "h1", text: "1 Introduction" }, text(1), { kind: "h2", text: "1.1 Before" }, text(2), { kind: "h2", text: "1.1.1 Long before" }, text(3)],
      [{ kind: "h1", text: "2 The model" }, text(4), { kind: "h2", text: "2.1 Parts" }, text(5), label(20)], [label(28)], [label(31)],
    );
    expect(d.title).toBe("Looking at every word");
    expect(d.blocks.filter((b) => b.level).map((b) => [b.level, b.text])).toEqual([[1, "1 Introduction"], [2, "1.1 Before"], [3, "1.1.1 Long before"], [1, "2 The model"], [2, "2.1 Parts"]]);
  });

  it("lists scans, drawings and empty pages", async () => {
    const curve = "1 w 150 500 m 200 600 300 650 400 640 c S";
    const doc = await read(
      [{ kind: "title", text: "The cover" }, { kind: "p", text: "A course in three scanned parts, with a cover that has text of its own." }],
      [{ kind: "scan" }], [{ kind: "scan", tint: [90, 90, 90] }],
      [draw(curve)], [],
      [draw(curve, at(180, 520, "slow"), at(360, 620, "fast"), BODY)],
    );
    expect(doc.look).toEqual([
      { page: 2, why: "scan", bare: true }, { page: 3, why: "scan", bare: true }, { page: 4, why: "drawn", bare: true }, { page: 6, why: "drawn" },
    ]);
    expect(doc.blank).toEqual([5]);
    // The words in a drawing stay together, where the drawing stands.
    expect(doc.blocks.find((b) => b.page === 6)!.text).toBe("[drawing: slow, fast]");
  });

  it("doesn't take a frame around text for a drawing", async () => {
    const frame = "1 w 70 640 m 70 645 75 650 80 650 c 500 650 l 505 650 510 645 510 640 c 510 580 l 70 580 l h S";
    const doc = await read([draw(frame, at(80, 625, "Remember: a sentence in a box with round corners is still a sentence."), at(80, 611, "It goes on over two lines, and both are the text of the page here."), BODY)]);
    expect(doc.look).toEqual([]);
  });
});

describe("headings", () => {
  it("doesn't take headings that differ in their number for the line at the top of every page", async () => {
    const page = (n: number): PdfItem[] => [{ kind: "h1", text: `Problem ${n}` }, { kind: "p", text: `What problem ${n} asks is said in a sentence of its own, and it is long enough to be one.` }];
    for (const header of ["Physics 101, sheet 3", undefined]) {
      const doc = await readPdf(makePdf({ header, numbers: true, pages: [1, 2, 3, 4].map(page) }));
      expect(doc.blocks.filter((b) => b.level).map((b) => b.text)).toEqual(["Problem 1", "Problem 2", "Problem 3", "Problem 4"]);
      expect(doc.blocks.some((b) => /Physics 101|^\d$/.test(b.text))).toBe(false);
    }
  });

  it("finds numbered ones, and leaves a numbered list alone", async () => {
    const doc = await read([
      { kind: "h1", text: "1. Introduction" }, { kind: "p", text: "The introduction says what the paper is about, in a sentence that is long enough." },
      { kind: "h1", text: "2. Method" }, { kind: "p", text: "The method is described here, in a sentence of about the same length as before." },
      { kind: "p", text: "1. Take two samples." }, { kind: "p", text: "2. Weigh them." }, { kind: "p", text: "3. Write down both." },
    ]);
    expect(doc.blocks.filter((b) => b.kind === "heading").map((b) => b.text)).toEqual(["1. Introduction", "2. Method"]);
  });
});
