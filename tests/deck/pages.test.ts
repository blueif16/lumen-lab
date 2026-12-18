// A step too long for the bubble is cut into pages at the ends of its sentences. This is where those ends are found.
import { describe, expect, it } from "vitest";
import { sentencesOf } from "../../components/guide/pages";

const split = (text: string) => sentencesOf(text).map(([a, b]) => text.slice(a, b).trim());

describe("the sentences of a step", () => {
  it("English sentences, each with its own end", () => {
    expect(split("The robot sees the cup. Then it moves its arm! It stops at the edge.")).toEqual([
      "The robot sees the cup.", "Then it moves its arm!", "It stops at the edge.",
    ]);
  });

  it("a question is a sentence of its own", () => {
    expect(split("What does the arm do next? It reaches for the cup.")).toEqual(["What does the arm do next?", "It reaches for the cup."]);
    expect(split("It reaches for the cup. Can you see where?")).toEqual(["It reaches for the cup.", "Can you see where?"]);
  });

  it("a decimal number is not the end of a sentence", () => {
    expect(split("Success rose by 2.4% on the new tasks. That's small, but real.")).toEqual([
      "Success rose by 2.4% on the new tasks.", "That's small, but real.",
    ]);
    expect(split("It runs at 3.5 Hz.")).toEqual(["It runs at 3.5 Hz."]);
  });

  it("Chinese full stop, exclamation and question marks, with no space after them", () => {
    expect(split("机器人看到了杯子。然后它伸出手臂！它够得到吗？")).toEqual(["机器人看到了杯子。", "然后它伸出手臂！", "它够得到吗？"]);
    expect(split("准确率提高了2.4%。这不算多。")).toEqual(["准确率提高了2.4%。", "这不算多。"]);
  });

  it("a closing quote or bracket stays with its sentence, and a last sentence without a mark still counts", () => {
    expect(split("He said \"stop.\" Then the arm waited (for 2 s.) And then")).toEqual(["He said \"stop.\"", "Then the arm waited (for 2 s.)", "And then"]);
  });

  it("the sentences cover the whole text in order, so a page is one slice of it", () => {
    for (const text of ["One. Two? Three!", "  Leading space. And a trailing one.  ", "第一句。第二句！", "No end at all", ""]) {
      const parts = sentencesOf(text);
      parts.forEach(([a, b], i) => {
        expect(a).toBeLessThan(b);
        if (i) expect(a).toBe(parts[i - 1][1]);
      });
      expect(parts.map(([a, b]) => text.slice(a, b)).join("").trim()).toBe(text.trim());
    }
  });
});
