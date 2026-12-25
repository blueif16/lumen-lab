import { describe, expect, it } from "vitest";
import { readingOf } from "../../lib/passages/reading";
import type { DocumentInfo } from "../../lib/roadmap/source";

const info = (more: Partial<DocumentInfo>): DocumentInfo => ({ kind: "pdf", pages: 12, read: 12, pictures: [], chars: 100, kept: 100, courseId: "c_1", ...more });

describe("what was read of a document", () => {
  it("says so in one line when nothing is missing", () => {
    expect(readingOf(info({}))).toEqual({ pages: 12, words: "We read all 12 pages.", notes: [] });
    expect(readingOf(info({ kind: "text", pages: null, read: null })).words).toBe("We read all of it.");
  });

  it("names every page that isn't there as it should be, and why", () => {
    const r = readingOf(info({
      pages: 3_000, read: 2_000, blank: [2], morePictures: 7, chars: 900_000, kept: 60_000,
      look: [{ page: 3, why: "scan", bare: true, seen: true }, { page: 4, why: "scan", bare: true, seen: true }, { page: 6, why: "scan", bare: true, tries: 2 }, { page: 9, why: "drawn", bare: true, tries: 1 }, { page: 60, why: "scan", bare: true }, { page: 61, why: "scan", bare: true }, { page: 10, why: "formulas", much: 3 }, { page: 11, why: "drawn" }, { page: 12, why: "formulas", seen: true }],
    }));
    expect(r.words).toBe("We read 1,996 of its 3,000 pages.");
    expect(r.notes).toEqual([
      { kind: "unread", pages: [6, 9], words: "Pages 6 and 9 are pictures, and we couldn't read what is on them." },
      { kind: "later", pages: [60, 61], words: "Pages 60–61 are pictures, and we haven't read them yet. When we make a unit, we read the ones it needs." },
      { kind: "beyond", pages: [], words: "Your document has 3,000 pages. We read the first 2,000." },
      { kind: "read", pages: [3, 4], words: "Pages 3–4 are pictures. We read what is on them." },
      { kind: "formulas", pages: [10], words: "Some formulas on page 10 may have come out wrong. Check them in your document." },
      { kind: "drawings", pages: [11], words: "On page 11 there is a drawing. The instructor knows the words in it, but he can't see it." },
      { kind: "blank", pages: [2], words: "Page 2 is empty." },
      { kind: "pictures", pages: [], words: "7 pictures were left out." },
      { kind: "long", pages: [], words: expect.stringContaining("full text of its own pages") },
    ]);
  });

  it("names a few places of many, and says how many more there are", () => {
    const pages = Array.from({ length: 30 }, (_, i) => 2 * i + 1);
    const words = readingOf(info({ pages: 100, read: 100, look: [...pages, 70, 71].map((page) => ({ page, why: "formulas" as const })) })).notes[0].words;
    expect(words).toBe("Some formulas on pages 1, 3, 5, 7, 9, 11, 13, 15, 17, 19 and 22 more may have come out wrong. Check them in your document.");
  });
});
