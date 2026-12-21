// Every thing has one outside: its type can be made bigger or smaller, by him (a `size` item) and by the student (`sized`).
import { describe, expect, it } from "vitest";
import { boardEventSchema, boardItemSchema, BOARD_ITEMS } from "../../lib/board/types";
import { eventLine, itemLine } from "../../lib/board/log";

describe("text size", () => {
  it("is an item he may write, for any thing", () => {
    expect(BOARD_ITEMS).toContain("size");
    expect(boardItemSchema.safeParse({ type: "size", id: "f1", size: "xl" }).success).toBe(true);
    expect(boardItemSchema.safeParse({ type: "size", id: "f1", size: "huge" }).success).toBe(false);
    const place = { where: "next", of: null, col: null, row: null, w: 6, h: 8 };
    expect(boardItemSchema.safeParse({ type: "widget", id: "w1", place, size: "l", widget: { kind: "quiz", title: "Q", data: {} } }).success).toBe(true);
  });
  it("is something the student does, and both are logged in words", () => {
    const e = boardEventSchema.parse({ type: "sized", id: "f1", size: "l" });
    if (e.type !== "sized") throw new Error("not a sized event");
    expect(eventLine(e)).toBe("- The student made the type in f1 large.\n");
    expect(itemLine({ type: "size", id: "f1", size: "s", turn: 2, seq: 3 })).toBe("- You made the type in f1 small.\n");
  });
});
