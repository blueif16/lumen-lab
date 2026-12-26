// What a slide asks and claims, read from its HTML, and the stand-in's answers read as the app reads the model's.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { claimsOf, checkSlide, drawingIn, questionsOf } from "../../lib/validate";
import { fake } from "../orchestrator/fake-model";
import { checkAnswers, drawingAsked } from "../stand-in/checks";

vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
const { asSolved, examineSlide, inPieces } = await import("../../lib/agents/look");

const { slides } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../fixtures/checks/slides.json"), "utf8")) as { slides: { id: string; set: string; title: string; html: string; wrong: string | null }[] };
const slide = (id: string) => slides.find((s) => s.id === id)!;

describe("what a slide asks", () => {
  it("finds every question with its one right answer in all the judged quizzes and games", () => {
    for (const s of slides.filter((x) => x.set === "quiz")) {
      const questions = questionsOf(s.html)!;
      expect(questions, s.id).not.toBeNull();
      expect(questions.length, s.id).toBeGreaterThan(0);
      for (const q of questions) {
        expect(q.ask.trim(), s.id).not.toBe("");
        expect(q.options.length, s.id).toBeGreaterThan(1);
        expect(q.right, `${s.id}: ${q.ask}`).toHaveLength(1);
        expect(q.options[q.right[0]], s.id).toBeTruthy();
      }
    }
  });
  it("asks of an order game what comes directly after each card, so a step that was left out shows", () => {
    const q = questionsOf(slide("56b03870").html)!.find((x) => /directly after "Lungs/.test(x.ask))!;
    expect(q.options[q.right[0]]).toMatch(/Left ventricle/i);
    expect(q.options.some((o) => /Left atrium/i.test(o))).toBe(false);
  });
  it("asks nothing of a slide that only tells", () => {
    expect(questionsOf(slide("67c71c4b").html)).toBeNull();
    expect(questionsOf("<p>no section</p>")).toBeNull();
  });
});

describe("the newer kinds of slide", () => {
  it("asks which line has the mistake, in the order they stand, so the mistake that belongs there isn't taken for ours", () => {
    const html = `<section data-slide class="game_spot" lang="en"><h1>Six at the table</h1><div class="body"><ol><li>6 ÷ 4 = 1.5<p>Yes.</p></li><li>So 2 eggs become <del>4 eggs</del><ins>3 eggs</ins>.<p>2 × 1.5 = 3.</p></li><li>300 g become 450 g.<p>Yes.</p></li></ol></div></section>`;
    const [q] = questionsOf(html)!;
    expect(q).toMatchObject({ how: "tap", right: [1] });
    expect(q.options[1]).toContain("4 eggs");
    expect(q.options[1]).not.toContain("3 eggs");
  });
  it("has a drawing the page works out looked at as a picture too", () => {
    expect(drawingIn('<section data-slide class="concept_diagram"><figure><script type="application/json" class="scene">{"draw":"light"}</script></figure></section>')).toBe("scene");
  });
});

describe("what a slide shows", () => {
  it("tells a free drawing from boxes and arrows in all the judged ones", () => {
    for (const s of slides) if (s.set !== "quiz") expect(drawingIn(s.html), s.id).toBe(s.set === "boxes" ? "flow" : "free");
  });
  it("claims what is printed, and what the drawing says of itself", () => {
    const claims = claimsOf(slide("67c71c4b").html).join("\n");
    expect(claims).toContain("The Moon is always half lit by the Sun");
    expect(claims).toMatch(/the drawing's own description/);
  });
});

describe("what goes to the repair", () => {
  it("keeps every word of a long finding, in pieces that aren't cut off", () => {
    const text = `The question "Why? And how?" doesn't hold. ${"One more reason that counts. ".repeat(30)}${"x".repeat(900)}`;
    const pieces = inPieces(text);
    expect(pieces.every((p) => p.message.length <= 390)).toBe(true);
    expect(pieces.map((p) => p.message).join("").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
  });
  it("does it for Chinese, which has no spaces", () => {
    const text = "光线画反了。".repeat(120);
    expect(inPieces(text).map((p) => p.message).join("").replace(/\s/g, "")).toBe(text);
  });
  it("doesn't call a drawing right when there is no picture of it", async () => {
    fake.reset();
    const seen = await examineSlide({ system: "s", affinityKey: "a" }, { where: "slide 1", title: "t", point: "", source: "The slide records", html: slide("67c71c4b").html, picture: null });
    expect(seen.verdict).toBe("unchecked");
    expect(fake.calls).toEqual([]);
  });
});

describe("a question about something drawn", () => {
  const PICTURE = "data:image/webp;base64,AA";
  const asked = (html: string, picture: string | null) => examineSlide({ system: "s", affinityKey: "a" }, { where: "slide 1", title: "t", point: "", source: "The slide records", html, picture });
  const drawnQuestion = slides.find((s) => s.set === "quiz" && drawingIn(s.html) === "free")!;
  /** Says of every question what its key says, as the model does when it holds. */
  const right = (html: string) => (user: string) => {
    const qs = questionsOf(html)!;
    return JSON.stringify({ questions: user.split("\n## Question ").slice(1).map((part, i) => ({ question: i + 1, because: "x", fits: [Number(new RegExp(`^(\\d+)\\. ${qs[i].options[qs[i].right[0]].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m").exec(part)![1])] })) });
  };

  it("is answered with the drawing in sight, and the drawing is looked at as well", async () => {
    fake.reset();
    const answer = right(drawnQuestion.html);
    fake.script.router = (o) => (o.user.startsWith("ROLE: check_slide") ? JSON.stringify({ shows: "x", wrong: [{ what: "The arrow points in.", why: "It points out.", fix: "Turn it." }] }) : answer(o.user));
    expect((await asked(drawnQuestion.html, PICTURE)).verdict).toBe("wrong");
    expect(fake.calls.map((c) => c.picture)).toEqual([PICTURE, PICTURE]);
    expect((await asked(drawnQuestion.html, null)).verdict).toBe("unchecked");
  });
  it("is no reason to look at a picture when it has none", async () => {
    fake.reset();
    const { html } = slide("56b03870");
    fake.script.router = (o) => right(html)(o.user);
    await asked(html, PICTURE);
    expect(fake.calls.every((c) => c.picture === null && c.user.startsWith("ROLE: check_question"))).toBe(true);
  });
  it("counts a picture from their own material as one", async () => {
    fake.reset();
    fake.script.router = () => JSON.stringify({ shows: "x", wrong: [] });
    await asked('<section data-slide class="concept_bullets"><h1>The heart</h1><p>It has four chambers.</p><img src="data:image/png;base64,AA" alt="The heart"></section>', PICTURE);
    expect(fake.calls[0].picture).toBe(PICTURE);
  });
  it("looks at a label game with its names in place, because an unsolved one shows none", () => {
    expect(asSolved('<section data-slide class="game_label" lang="en">')).toBe('<section data-slide class="concept_diagram" lang="en">');
    expect(asSolved(drawnQuestion.html)).toBe(drawnQuestion.html);
  });
});

describe("the stand-in", () => {
  it("draws slides the app accepts, right and wrong, and the look tells them apart", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.reset();
    fake.script.router = (o) => JSON.stringify(checkAnswers.check_slide(o.user));
    const act = drawingAsked("draw it with a mistake")!;
    for (const [brief, verdict] of [[act.brief, "wrong"], [drawingAsked("Draw it")!.brief, "holds"]] as const) {
      const made = checkSlide(checkAnswers.slide_builder(`ROLE: slide_builder\n{"title": "${act.title}",\n "brief": "${brief}"}`) as string, { title: act.title, template: "concept_diagram", truncated: false });
      expect(made.issues).toEqual([]);
      expect((await examineSlide({ system: "s", affinityKey: "a" }, { where: "slide 1", title: act.title, point: "", source: "The slide records", html: made.html, picture: "data:image/webp;base64,AA" })).verdict).toBe(verdict);
    }
    const fixed = checkSlide(checkAnswers.repair(`ROLE: repair\nTitle: ${act.title}`) as string, { title: act.title, template: "concept_diagram", truncated: false });
    expect(fixed.issues).toEqual([]);
    expect(fixed.html).not.toContain("points into");
  });
});
