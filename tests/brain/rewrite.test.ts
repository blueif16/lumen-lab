// A widget of his that the check refuses doesn't vanish: a job writes it again from what he wrote and what was wrong.
import { describe, expect, it } from "vitest";
import { rewriteBrief } from "../../lib/agents/board";
import { boardItemSchema } from "../../lib/board/types";

describe("rewriteBrief", () => {
  it("says what was wrong first, and fits a job's brief", () => {
    const data = { questions: Array.from({ length: 5 }, (_, i) => ({ question: `Question ${i} `.repeat(20), options: ["a", "b", "c"], answer: null })) };
    const brief = rewriteBrief(data, ["data.questions.2.answer: Invalid input"]);
    expect(brief.startsWith("He wrote this himself and the check refused it: data.questions.2.answer")).toBe(true);
    expect(brief.length).toBeLessThanOrEqual(800);
    const place = { where: "next", of: null, col: null, row: null, w: 6, h: 8 };
    expect(boardItemSchema.safeParse({ type: "job", id: "q1", place, kind: "quiz", title: "Quiz", brief }).success).toBe(true);
  });
  it("keeps all of a small widget", () => {
    const brief = rewriteBrief({ cards: [{ front: "a", back: "b" }] }, ["data.cards: Too small"]);
    expect(brief.endsWith('{"cards":[{"front":"a","back":"b"}]}')).toBe(true);
  });
});
