// What a question came to, and what "Show it another way" offers for it.
import { describe, expect, it } from "vitest";
import { otherWays, resultOf } from "../../components/guide/ways";
import type { Exchange } from "../../lib/client/session-store";
import { answer } from "../deck/fixtures";

const x = { answer: answer("a1", "n1", "e1", { status: "ready" }), cards: [], shown: false } as unknown as Exchange;

describe("an answer", () => {
  it("in words can go on the board, and one he gave there isn't offered there again but in words", () => {
    const said = resultOf(x, () => null)!, onBoard = resultOf(x, () => null, true)!;
    expect([said.format, onBoard.format]).toEqual(["answer", "board"]);
    expect(otherWays(said.format, [], false)).toContain("board");
    expect(otherWays(onBoard.format, [], false)).toContain("answer");
    expect(otherWays(onBoard.format, [], false)).not.toContain("board");
  });
});
