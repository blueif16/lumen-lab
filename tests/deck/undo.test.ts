import { describe, expect, it } from "vitest";
import { isUndo } from "@/components/deck/undo";

const keys = (more: Partial<Parameters<typeof isUndo>[0]>) => ({ key: "z", code: "KeyZ", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, ...more });

describe("taking the last line of the pen back with the keyboard", () => {
  it("is Ctrl+Z, and Cmd+Z on a Mac", () => {
    expect(isUndo(keys({}))).toBe(true);
    expect(isUndo(keys({ ctrlKey: false, metaKey: true }))).toBe(true);
    expect(isUndo(keys({ ctrlKey: false }))).toBe(false);
    expect(isUndo(keys({ shiftKey: true, key: "Z" }))).toBe(false);
  });
  it("goes by the letter on the key, also on a German keyboard, and by its place where the letters are others", () => {
    expect(isUndo(keys({ code: "KeyY" }))).toBe(true);
    expect(isUndo(keys({ key: "y" }))).toBe(false);
    expect(isUndo(keys({ key: "я" }))).toBe(true);
  });
  it("leaves the words in a box to the browser, and means the line while the box is empty", () => {
    expect(isUndo(keys({}), "Why is")).toBe(false);
    expect(isUndo(keys({}), "")).toBe(true);
  });
});
