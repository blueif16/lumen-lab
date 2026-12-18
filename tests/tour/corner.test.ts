// The card's corner: never on what he's talking about, and it moves only when its own corner gets taken.
import { describe, expect, it } from "vitest";
import { cornerBox, pickCorner, type Thing } from "../../lib/tour/corner";

const stage = { w: 1400, h: 800 };
const card = { w: 360, h: 200 };
/** Something sitting exactly in that corner's place. */
const on = (corner: Parameters<typeof cornerBox>[0], aim = false): Thing => ({ ...cornerBox(corner, stage, card), aim });

describe("where the card sits", () => {
  it("bottom left when the stage is free", () => {
    expect(pickCorner(stage, card, [], null)).toBe("bottomLeft");
  });

  it("stays in its corner while that is free, even when an earlier one is free too", () => {
    expect(pickCorner(stage, card, [], "topRight")).toBe("topRight");
  });

  it("moves to the next free corner when something comes into its own", () => {
    expect(pickCorner(stage, card, [on("bottomLeft")], "bottomLeft")).toBe("topLeft");
    expect(pickCorner(stage, card, [on("bottomLeft"), on("topLeft")], "bottomLeft")).toBe("topRight");
  });

  it("every corner taken: the one that covers least", () => {
    const small = { ...cornerBox("topRight", stage, card), w: 20, h: 20 };
    expect(pickCorner(stage, card, [on("bottomLeft"), on("topLeft"), small, on("bottomRight")], null)).toBe("topRight");
  });

  it("every corner taken: never what he points at while another corner is clear of it, however much else that covers", () => {
    const aim = { ...cornerBox("topLeft", stage, card), w: 10, h: 10, aim: true };
    const things = [on("bottomLeft"), aim, on("topRight"), on("bottomRight")];
    expect(pickCorner(stage, card, things, null)).not.toBe("topLeft");
  });
});
