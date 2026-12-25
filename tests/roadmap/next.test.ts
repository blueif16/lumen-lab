// The one button at the top of a course's page: what it does in every state a course of units can be in.
import { describe, expect, it } from "vitest";
import { isToMake, mainOf, stepIn, unitState } from "../../components/course/next";
import { copy } from "../../lib/copy";
import { NONE } from "../../lib/progress";
import type { CourseMap, Unit } from "../../lib/roadmap/types";

const words = copy.course, H = 3600_000, now = 1000 * H;
const unit = (n: number, status: Unit["status"], ids: string[] = [], opensAt: number | null = null): Unit => ({ n, title: `U${n}`, about: "", sections: ["a"], status, opensAt, slideIds: ids });
const ready = (...ids: string[]) => ids.map((id) => ({ id, status: "ready" as const }));
const main = (units: Unit[], over: { done?: string[]; started?: string[]; at?: string; due?: number } = {}, slides = ready("a", "b", "c", "d")) =>
  mainOf(stepIn({ courseId: "c", topic: "", status: "ready", units, sources: [], createdAt: 0 } as CourseMap, slides, { ...NONE, done: over.done ?? [], started: over.started ?? [], at: over.at ? { slideId: over.at, sessionId: "s" } : null }, now), over.due ?? 0);
const one = unit(1, "ready", ["a", "b"]), locked = unit(2, "planned", [], now + 14 * H), finished = { done: ["a", "b"], at: "b" };

describe("the one thing to do next", () => {
  it.each<[string, ReturnType<typeof main>, ReturnType<typeof main>]>([
    ["study a unit that's there", main([one, locked]), { does: "study", unit: 1, label: words.study(1) }],
    ["go on in the unit they are in the middle of", main([one, locked], { done: ["a"], started: ["b"], at: "b" }), { does: "study", unit: 1, label: words.keepStudying }],
    ["go on in it while the next one is being made", main([one, unit(2, "making")], { done: ["a"], started: ["b"], at: "b" }), { does: "study", unit: 1, label: words.keepStudying }],
    ["make the next one", main([one, unit(2, "planned")], finished), { does: "make", unit: 2, label: words.make(2) }],
    ["try again when it couldn't be made", main([one, unit(2, "failed")], finished), { does: "make", unit: 2, label: words.tryAgain }],
    ["answer what is due while the next one is locked", main([one, locked], { ...finished, due: 2 }), { does: "study", unit: null, label: words.keepStudying }],
    ["look at the last one again when nothing else can be done", main([one, locked], finished), { does: "study", unit: 1, label: words.studyAgain(1) }],
    ["the same when everything is finished", main([one, unit(2, "ready", ["c"])], { done: ["a", "b", "c"] }), { does: "study", unit: 2, label: words.studyAgain(2) }],
    ["nothing while the first one is being made", main([unit(1, "making"), unit(2, "planned")]), null],
  ])("%s", (_, is, should) => expect(is).toEqual(should));
});

describe("a no to making a unit", () => {
  it("says nothing any more once another tab got it made, and still does when that isn't known", () => {
    const at = (status: Unit["status"]) => isToMake({ units: [one, unit(2, status)] } as CourseMap, 2);
    expect([at("making"), at("ready"), at("failed"), at("planned"), isToMake(null, 2)]).toEqual([false, false, true, true, true]);
  });
});

describe("a unit", () => {
  it("is finished when every slide that could be read is, and not because it was made", () => {
    const of = (u: Unit, done: string[], started: string[] = []) => unitState(u, [...ready("a", "b"), { id: "x", status: "failed" }], { done, started, at: null });
    expect([of(one, []), of(one, [], ["a"]), of(one, ["a"]), of(one, ["a", "b"])]).toEqual(["made", "started", "started", "done"]);
    expect(of(unit(1, "ready", ["a", "x"]), ["a"])).toBe("done");
    expect([of(unit(1, "making"), []), of(unit(1, "failed"), []), of(locked, [])]).toEqual(["making", "failed", "planned"]);
  });
});
