// A picture's side of the widget protocol (components/widget/picture/driver.ts), with the board's real hub: his set and call reach
// it, its state and marks reach him, and a mark behaves as in a frame.
import { describe, expect, it, vi } from "vitest";
import { createDriver } from "@/components/widget/picture/driver";
import type { Mark, WidgetEvent } from "@/lib/board/types";
import type { FrameCommand } from "@/lib/widgets/live";
import { createWidgetHub } from "@/lib/widgets/live";

const offers = { state: ["found", "done"], actions: ["show"], marks: ["done"] };
const own: Mark[] = [{ id: "done", when: null, note: "They found {found}.{detail}" }];
function made(marks: Mark[] = []) {
  const told: WidgetEvent[] = [];
  const got: FrameCommand[] = [];
  const driver = createDriver({ marks, own, tell: (e) => told.push(e), command: (c) => got.push(c) });
  return { driver, told, got };
}

describe("a picture on the board", () => {
  it("gets what he did before it was ready, once it is", () => {
    const hub = createWidgetHub();
    const { driver, got } = made();
    driver.attach(hub, "p1");
    hub.command({ type: "set", id: "p1", values: { spot: 2 } });
    expect(got).toEqual([]);
    driver.state({ found: 0 });
    driver.ready(offers);
    expect(got).toEqual([{ type: "set", values: { spot: 2 } }]);
    hub.command({ type: "call", id: "p1", action: "show" });
    expect(got).toHaveLength(2);
    expect(hub.snapshot(["p1"])).toEqual({ p1: { found: 0 } });
  });

  it("tells its mark with the state it speaks of, once", () => {
    const hub = createWidgetHub();
    const heard = vi.fn();
    hub.onMark(heard);
    const { driver } = made();
    driver.attach(hub, "p1");
    driver.ready(offers);
    driver.state({ found: 3, done: true });
    driver.mark("done", { detail: " Shown to them: \"Icarus\"." });
    driver.mark("done");
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledWith({ id: "p1", mark: "done", note: "They found 3. Shown to them: \"Icarus\"." });
  });

  it("watches the spec's marks, and uses one of them instead of its own", () => {
    const { driver, told } = made([{ id: "two", when: { state: "found", op: "reach", value: 2 }, note: "Two found." }, { id: "done", when: null, note: "Mine." }]);
    driver.state({ found: 0 });
    driver.ready(offers);
    driver.state({ found: 2 });
    driver.mark("done");
    expect(told.filter((e) => e.type === "mark").map((e) => e.note)).toEqual(["Two found.", "Mine."]);
  });

  it("is ready again for a hub that comes later (React mounts it twice in development)", () => {
    const hub = createWidgetHub();
    const { driver } = made();
    driver.attach(null, "p1")();
    driver.state({ found: 1 });
    driver.ready(offers);
    driver.attach(hub, "p1");
    expect(hub.get("p1")).toMatchObject({ offers, values: { found: 1 } });
  });
});
