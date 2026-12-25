// A document in passages: nothing of it is lost, each piece knows its page and section, and what is cut for a prompt still
// says which page every part is on.
import { describe, expect, it } from "vitest";
import type { DocBlock } from "../../lib/ingest/document";
import { passagesOf, PER_PAGE, pieces, resettled, STEP } from "../../lib/passages/cut";
import { fits, planText, sizeOf, startOf, toText } from "../../lib/passages/text";

const h = (level: number, text: string, page: number | null = 1): DocBlock => ({ kind: "heading", level, text, page });
const p = (text: string, page: number | null = 1, pageEnd?: number): DocBlock => ({ kind: "text", level: 0, text, page, ...(pageEnd && { pageEnd }) });
const sentences = (about: string, n: number) => Array.from({ length: n }, (_, i) => `Sentence ${i} says something about ${about}.`).join(" ");

describe("cutting a document into passages", () => {
  it("keeps the page and the headings with every piece, and cuts at the end of each page", () => {
    const all = passagesOf([h(1, "Tides"), p("The Moon pulls."), h(2, "Why twice", 1), p("There are two bulges.", 1), p("They face each other.", 2), h(1, "Boats", 3), p("They wait for high water.", 3)]);
    expect(all.map((x) => [x.n, x.page, x.section, x.level, x.text])).toEqual([
      [PER_PAGE + STEP, 1, "Tides", 1, "The Moon pulls."], [PER_PAGE + 2 * STEP, 1, "Tides › Why twice", 2, "There are two bulges."],
      [2 * PER_PAGE + STEP, 2, "Tides › Why twice", null, "They face each other."], [3 * PER_PAGE + STEP, 3, "Boats", 1, "They wait for high water."],
    ]);
  });

  it("says both pages of a paragraph that goes over, and starts the next passage on the second", () => {
    const all = passagesOf([p("It begins here and goes on", 4, 5), p("Then the next.", 5)]);
    expect(all.map((x) => [x.page, x.pageEnd, x.text])).toEqual([[4, 5, "It begins here and goes on"], [5, 5, "Then the next."]]);
    expect(toText(all, all)).toBe("[Page 4]\n\nIt begins here and goes on\n\n[Page 5]\n\nThen the next.");
  });

  it("puts a heading at the foot of a page with the text it names", () => {
    expect(passagesOf([p("End.", 1), h(1, "New part", 1), p("Its text.", 2)]).map((x) => [x.page, x.level, x.text])).toEqual([[1, null, "End."], [2, 1, "Its text."]]);
  });

  it("marks references, thanks and contents as an aside, up to the next heading of their level", () => {
    const all = passagesOf([h(1, "Inhaltsverzeichnis"), p("1 Gezeiten 3"), h(1, "1 Tides"), p("a"), h(1, "7. References"), p("Smith, J."), h(2, "Further"), p("Jones."), h(1, "8 Appendix"), p("A table.")]);
    expect(all.filter((x) => x.kind === "aside").map((x) => x.text)).toEqual(["1 Gezeiten 3", "Smith, J.", "Jones."]);
    expect(planText(all, 10_000)).toBe("[Page 1]\n\n## 1 Tides\n\na\n\n## 8 Appendix\n\nA table.");
  });

  it("cuts a long paragraph between sentences, a table between rows, and a text without either somewhere", () => {
    const text = sentences("the sea", 100);
    const cut = pieces(text);
    expect(cut.join(" ")).toBe(text);
    for (const c of cut) { expect(c.length).toBeLessThanOrEqual(1_800); expect(c.endsWith(".")).toBe(true); }
    const table = Array.from({ length: 120 }, (_, i) => `Plan ${i} | ${i * 10} | ${i} euros`).join("\n");
    expect(pieces(table).join("\n")).toBe(table);
    const chinese = "植物白天和夜里都在呼吸。".repeat(400);
    expect(pieces(chinese).join("")).toBe(chinese);
    expect(pieces("x".repeat(5_000)).join("")).toBe("x".repeat(5_000));
  });

  it("never cuts a character in half, which the database couldn't read back", () => {
    for (const lead of ["", "x"]) {
      const cut = pieces(lead + "𠀀".repeat(3_000));
      expect(cut.join("")).toBe(lead + "𠀀".repeat(3_000));
      expect(cut.every((c) => c.isWellFormed())).toBe(true);
      for (const max of [9, 10]) expect(startOf(lead + "𝑚".repeat(40), max).isWellFormed()).toBe(true);
    }
  });

  it("puts passages back under the headings that stand before them", () => {
    const all = passagesOf([h(1, "Tides"), p("a"), h(3, "Home › Moon"), p("b"), p("c", 2), h(2, "Sun", 2), h(1, "References", 3), p("d", 3), p("e", 4), h(1, "Boats", 4), p("f", 4)]);
    expect(resettled(all)).toEqual([]);
    const wrong = all.map((x) => (x.level ? x : { ...x, section: "Tides", kind: "text" as const }));
    expect(resettled(wrong).map((x) => [x.text, x.section, x.kind])).toEqual([["c", "Tides › Home > Moon", "text"], ["e", "References", "aside"]]);
  });
});

describe("the text for a plan", () => {
  const long = [1, 2, 3, 4, 5, 6].flatMap((n) => [h(1, `Part ${n}`, n * 10), ...[0, 1, 2, 3].map((k) => p(sentences(`part ${n}, page ${n * 10 + k}`, n === 3 ? 60 : 12), n * 10 + k))]);
  const all = passagesOf(long);

  it("is the whole document when that fits", () => {
    expect(fits(all, 100_000)).toBe(true);
    expect(planText(all, 100_000)).not.toContain("[…]");
  });

  it("has the contents with their pages, then the start of every part, each under its own page", () => {
    const text = planText(all, 8_000);
    expect(text.length).toBeLessThanOrEqual(8_000);
    expect(text.length).toBeGreaterThan(5_500);
    expect(sizeOf(all)).toBeGreaterThan(16_000);
    for (const n of [1, 2, 3, 4, 5, 6]) {
      expect(text).toContain(`- Part ${n} (p. ${n * 10})`);
      expect(text).toContain(`[Page ${n * 10}]\n\n## Part ${n}\n\nSentence 0 says something about part ${n}, page ${n * 10}.`);
    }
    // Every sentence that is shown stands under the page it is on.
    let page = 0;
    for (const line of text.split("\n")) {
      page = Number(/^\[Page (\d+)\]$/.exec(line)?.[1] ?? page);
      for (const [, on] of line.matchAll(/, page (\d+)\./g)) expect(Number(on)).toBe(page);
    }
  });

  it("goes into a long chapter at several places and not only where it starts", () => {
    const book = passagesOf([1, 2, 3, 4, 5].flatMap((n) => [h(1, `Chapter ${n}`, n * 100), ...Array.from({ length: 90 }, (_, k) => p(sentences(`page ${n * 100 + k}`, 12), n * 100 + k))]));
    const text = planText(book, 60_000);
    expect(text.length).toBeLessThanOrEqual(60_000);
    const pages = [...text.matchAll(/^\[Page (\d+)\]$/gm)].map((m) => Number(m[1]));
    for (const n of [1, 2, 3, 4, 5]) expect(Math.max(...pages.filter((x) => Math.floor(x / 100) === n))).toBeGreaterThan(n * 100 + 60);
  });

  it("gives something from everywhere when there are no headings", () => {
    const plain = passagesOf(Array.from({ length: 40 }, (_, i) => p(sentences(`page ${i + 1}`, 20), i + 1)));
    const pages = [...planText(plain, 9_000).matchAll(/^\[Page (\d+)\]$/gm)].map((m) => Number(m[1]));
    expect(pages[0]).toBe(1);
    expect(Math.max(...pages)).toBeGreaterThan(30);
    expect(pages.length).toBeGreaterThanOrEqual(5);
  });
});
