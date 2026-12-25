// What his card at the last slide is about: the course, or one unit of it.
import { describe, expect, it } from "vitest";
import { endOf, wayOn } from "../../components/guide/end";
import { words } from "../../components/guide/words";
import type { UnitInLesson } from "../../lib/roadmap/types";
import type { LessonPlace } from "../../lib/types";
import { branch, node } from "../deck/fixtures";

const slide = (id: string) => ({ ...node(id, id.slice(1)), slideId: `s${id}` });
const unit = (n: number, slideIds: string[], patch: Partial<UnitInLesson> = {}): UnitInLesson => ({ n, title: `Title ${n}`, status: slideIds.length ? "ready" : "planned", opensAt: null, slideIds, ...patch });
const done = (...ids: string[]) => Object.fromEntries(ids.map((nodeId) => [nodeId, { nodeId, lessonId: "l", stepId: "s", done: true } satisfies LessonPlace]));
const nodes = [slide("n1"), slide("n2"), slide("n3"), branch("nb", "n3", "3.a", 1)];

describe("the last slide", () => {
  it("is the end of the whole course when nothing comes after it, and names what they haven't finished", () => {
    expect(endOf(undefined, nodes, done("n1", "n3"))).toMatchObject({ unit: null, next: null, slides: 3, open: [{ id: "n2" }] });
    expect(endOf([unit(1, ["sn1"]), unit(2, ["sn2", "sn3"])], nodes, done("n1"))).toMatchObject({ unit: null, next: null, slides: 3, open: [{ id: "n2" }, { id: "n3" }] });
  });
  it("is the end of a unit when more units come, and only that unit's slides count there", () => {
    const units = [unit(1, ["sn1"]), unit(2, ["sn2", "sn3"]), unit(3, []), unit(4, [])];
    expect(endOf(units, nodes, done("n2", "n3"))).toMatchObject({ unit: 2, next: { n: 3 }, slides: 2, open: [] });
  });
});

describe("the way on", () => {
  it("is into a unit that's ready, to the course's page when there's something to do there, and otherwise a wait", () => {
    const on = (patch: Partial<UnitInLesson>) => wayOn(unit(2, [], patch), 1000);
    expect([on({ status: "ready" }), on({ status: "making" }), on({ status: "failed" }), on({ opensAt: null }), on({ opensAt: 900 }), on({ opensAt: 2000 })]).toEqual(["study", null, "course", "course", "course", null]);
  });
  it("is said in whole sentences", () => {
    const { courseEnd: w } = words;
    expect(w.next(unit(2, []), false, "in 23 hours")).toBe("Unit 2, \u201cTitle 2\u201d, comes next. You can make it in 23 hours.");
    expect(w.unit(1, false)).toBe("You've finished unit 1.");
    expect([w.finished(1, 2), w.finished(2, 2), w.finished(8, 8)]).toEqual(["You finished 1 of 2 slides. This one is still open:", "You finished both slides.", "You finished all 8 slides."]);
  });
});
