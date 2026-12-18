import "./setup";
import { describe, expect, it } from "vitest";
import { CATALOG } from "../../lib/catalog";
import { editDistance, rank, similarity, stem, words, type Doc } from "../../lib/roadmap/search";

const docs: Doc[] = CATALOG.map((e) => ({
  hit: { kind: "catalog", id: e.slug, title: e.title, about: e.about, subject: e.subject, slides: e.files ? e.topics.length : 0, href: `/explore/${e.slug}` },
  title: e.title, parts: e.topics, about: `${e.about} ${e.audience}`, subject: e.subject, owner: null,
}));
const course = (id: string, title: string, parts: string[] = []): Doc => ({
  hit: { kind: "course", id, title, about: "", subject: null, slides: parts.length, href: `/courses/${id}` }, title, parts, about: "", subject: null, owner: null,
});
const top = (q: string, more: Doc[] = []) => rank(q, [...docs, ...more]);

describe("words", () => {
  it("meets the same word in its forms", () => {
    expect(stem("fractions")).toBe(stem("fraction"));
    expect(stem("recursion")).toBe(stem("recursive"));
    expect(stem("derivatives")).toBe(stem("derivative"));
    expect(stem("probabilities")).toBe(stem("probability"));
    expect(stem("learns")).toBe(stem("learning"));
    expect(stem("glass")).toBe("glass");
  });
  it("folds case and accents, and keeps other scripts", () => {
    expect(words("Pretérito IMPERFECTO").map((w) => w.raw)).toEqual(["preterito", "imperfecto"]);
    expect(words("汉字 parts").map((w) => w.raw)).toEqual(["汉字", "parts"]);
  });
  it("counts typos, swapped letters included", () => {
    expect(editDistance("fractoins", "fractions")).toBe(1);
    expect(editDistance("derivitive", "derivative")).toBe(1);
    expect(editDistance("abc", "xyzuvw")).toBe(3);
  });
  it("scores a word still being typed higher than a finished one", () => {
    const [q, d] = [words("frac")[0], words("fractions")[0]];
    expect(similarity(q, d, true)).toBeGreaterThan(similarity(q, d, false));
    expect(similarity(words("cat")[0], words("dog")[0])).toBe(0);
  });
});

describe("ranking", () => {
  it("finds a catalog course by a word of its title, a form of it, or a typo", () => {
    const want: [string, string][] = [
      ["fractions", "fractions"], ["fraction", "fractions"], ["fractoins", "fractions"], ["Fractions for kids", "fractions"],
      ["derivitives", "derivatives"], ["recursive functions", "recursion"], ["the printing press", "printing-press"], ["roman republic", "roman-republic"],
    ];
    for (const [q, id] of want) {
      const r = top(q);
      expect(r.close, q).toBe(true);
      expect(r.hits[0].id, q).toBe(id);
    }
  });
  it("finds as the student types", () => {
    expect(top("frac").hits[0].id).toBe("fractions");
    expect(top("recurs").hits[0].id).toBe("recursion");
  });
  it("finds a subject by any of its names", () => {
    const r = top("math");
    expect(r.close).toBe(true);
    expect(r.hits.slice(0, 3).map((h) => h.subject)).toEqual(["maths", "maths", "maths"]);
    expect(top("physics").hits.every((h) => h.subject === "science")).toBe(true);
  });
  it("finds a word that is only in the slides or topics", () => {
    expect(top("call stack").hits[0].id).toBe("recursion");
    expect(top("Keeling curve").hits[0].id).toBe("greenhouse");
  });
  it("says nothing is close for a topic it doesn't have", () => {
    for (const q of ["photosynthesis", "how do volcanoes erupt", "kubernetes networking", "photosynthesis in cells"]) expect(top(q).close, q).toBe(false);
    expect(top("").hits).toEqual([]);
    expect(top("how does it work").hits).toEqual([]);
  });
  it("finds the app's own courses by their slide titles", () => {
    const r = top("volcano eruptions", [course("c_1", "Volcanoes for curious kids", ["What is inside a volcano", "Why eruptions happen"])]);
    expect(r.close).toBe(true);
    expect(r.hits[0]).toMatchObject({ kind: "course", id: "c_1", href: "/courses/c_1" });
  });
  it("orders by score, keeps scores between 0 and 1, and shows at most 8", () => {
    const r = top("science");
    expect(r.hits.length).toBeLessThanOrEqual(8);
    for (const [a, b] of r.hits.slice(1).map((h, i) => [r.hits[i], h])) expect(a.score).toBeGreaterThanOrEqual(b.score);
    for (const h of r.hits) {
      expect(h.score).toBeGreaterThan(0);
      expect(h.score).toBeLessThanOrEqual(1);
    }
  });
});
