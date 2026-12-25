// The words he marks (lib/board/terms.ts).
import katex from "katex";
import { describe, expect, it } from "vitest";
import { findTerm, inText, markTerms } from "@/lib/board/terms";

const at = (tex: string, words: string) => { const span = findTerm(tex, words); return span && tex.slice(...span); };

describe("a term of a formula", () => {
  const rule = "w_{\\text{new}} = w - \\eta\\,\\frac{dL}{dw}";
  it("is found by its TeX, with or without dollars and spaces", () => {
    expect(at(rule, "\\eta")).toBe("\\eta");
    expect(at(rule, "$\\frac{dL}{dw}$")).toBe("\\frac{dL}{dw}");
    expect(at(rule, "\\eta\\, \\frac{dL} {dw}")).toBe("\\eta\\,\\frac{dL}{dw}");
    expect(at(rule, "w_{\\text{new}}")).toBe("w_{\\text{new}}");
    expect(at("\\frac{1}{2} m v^2", "v^2")).toBe("v^2");
  });
  it("is never cut out of a command or a group", () => {
    expect(at("a \\sin x + s", "s")).toBe("s");
    expect(findTerm("a \\sin x + s", "s")![0]).toBe(11);
    expect(at("\\sin x", "in")).toBeNull();
    expect(at("x^{2n}", "^{2")).toBeNull();
    expect(at(rule, "x^2")).toBeNull();
  });
  it("gets a class of its own, also two marks on one term and one in another", () => {
    const tex = markTerms(rule, ["\\eta", null, "\\eta\\,\\frac{dL}{dw}", "\\eta"]);
    const html = katex.renderToString(tex, { displayMode: true, throwOnError: true, strict: "ignore", trust: true });
    for (const n of [0, 2, 3]) expect(html).toContain(`bd-term-${n}`);
    expect(html).not.toContain("bd-term-1");
    expect(markTerms(rule, [null, "nowhere"])).toBe(rule);
  });
});

it("finds words of a text as they read, whatever their markup", () => {
  expect(inText("On ice there is **no friction**, so $a = g\\sin\\theta$.", "no friction, so")).toBe(true);
  expect(inText("On ice there is **no friction**.", "No Friction")).toBe(true);
  expect(inText("On ice there is **no friction**.", "less friction")).toBe(false);
});
