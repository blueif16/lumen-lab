import { describe, expect, it } from "vitest";
import { childLabel } from "../../lib/labels";
import { branchExit, firstTrunk, flatten, nextId, parentId, pathTo, prevId, siblings } from "../../lib/client/tree";
import type { TreeNode } from "../../lib/types";

const node = (id: string, parent: string | null, order: number, label: string): TreeNode => ({
  id, parentId: parent, order, label, sessionId: "s", kind: parent ? "branch" : "trunk", slideId: parent ? null : id, title: `Title ${label}`,
  status: "ready", html: "", summary: "", eventId: null, template: null, repairs: 0, fallback: false, error: null, answers: [],
});

// 3, 4 (4.a, 4.b (4.b.1, 4.b.2 (4.b.2.a)), 4.c), 5 — and out of order, because the server doesn't promise one.
const nodes = [
  node("t5", null, 5, "5"), node("b2", "b", 2, "4.b.2"), node("t3", null, 3, "3"), node("c", "t4", 3, "4.c"), node("a", "t4", 1, "4.a"),
  node("b", "t4", 2, "4.b"), node("t4", null, 4, "4"), node("b1", "b", 1, "4.b.1"), node("b2a", "b2", 1, "4.b.2.a"), node("e", "t5", 1, "5.a"),
];
const exit = (id: string) => {
  const e = branchExit(nodes, id);
  return e && [e.back.label, e.next?.label ?? null];
};

describe("tree", () => {
  it("walks the trunk by order, not by array position", () => {
    expect(firstTrunk(nodes)?.id).toBe("t3");
    expect(siblings(nodes, "t4").map((n) => n.label)).toEqual(["3", "4", "5"]);
    expect([nextId(nodes, "t3"), nextId(nodes, "t4"), nextId(nodes, "t5")]).toEqual(["t4", "t5", null]);
    expect([prevId(nodes, "t3"), prevId(nodes, "t4")]).toEqual([null, "t3"]);
  });
  it("stays inside a branch and stops at its ends", () => {
    expect([nextId(nodes, "a"), nextId(nodes, "b"), nextId(nodes, "c")]).toEqual(["b", "c", null]);
    expect([prevId(nodes, "a"), prevId(nodes, "b")]).toEqual([null, "a"]);
    expect(nextId(nodes, "b2")).toBe(null);
  });
  it("finds the way up and the path down", () => {
    expect([parentId(nodes, "b2a"), parentId(nodes, "a"), parentId(nodes, "t4")]).toEqual(["b2", "t4", null]);
    expect(pathTo(nodes, "b2a").map((n) => n.label)).toEqual(["4", "4.b", "4.b.2", "4.b.2.a"]);
    expect(pathTo(nodes, "t3").map((n) => n.label)).toEqual(["3"]);
  });
  it("offers a way out only at the end of a branch", () => {
    expect(exit("t4")).toBe(null);
    expect(exit("t5")).toBe(null);
    expect(exit("a")).toBe(null);
    expect(exit("c")).toEqual(["4", "5"]);
    // out of a nested branch: on to the next slide of the branch above it
    expect(exit("b2")).toEqual(["4.b", "4.c"]);
    expect(exit("b2a")).toEqual(["4.b.2", "4.c"]);
    expect(exit("e")).toEqual(["5", null]);
  });
  it("copes with unknown ids, orphans and loops", () => {
    for (const fn of [nextId, prevId, parentId]) expect(fn(nodes, "nope")).toBe(null);
    expect(siblings(nodes, "nope")).toEqual([]);
    expect(pathTo(nodes, "nope")).toEqual([]);
    expect(branchExit([], "nope")).toBe(null);
    expect(firstTrunk([])).toBe(null);
    const orphan = [node("x", "gone", 1, "9.a")];
    expect(parentId(orphan, "x")).toBe(null);
    expect(branchExit(orphan, "x")).toBe(null);
    const loop = [node("x", "y", 1, "x"), node("y", "x", 1, "y")];
    expect(pathTo(loop, "x")).toHaveLength(2);
    expect(flatten(loop)).toEqual([]);
  });
  it("lists every node once, in reading order, with the lines that carry on below it", () => {
    const rows = flatten(nodes);
    expect(rows.map((r) => r.node.label)).toEqual(["3", "4", "4.a", "4.b", "4.b.1", "4.b.2", "4.b.2.a", "4.c", "5", "5.a"]);
    expect(rows.map((r) => r.depth)).toEqual([0, 0, 1, 1, 2, 2, 3, 1, 0, 1]);
    expect(rows.find((r) => r.node.id === "b2a")!.open).toEqual([true, false, false]);
    expect(rows.find((r) => r.node.id === "b")!.children).toBe(2);
  });
  it("stays fast on a big tree", () => {
    const big: TreeNode[] = [];
    for (let i = 1; i <= 60; i++) {
      let parent = `t${i}`;
      big.push(node(parent, null, i, String(i)));
      for (let d = 0; d < 5; d++) {
        for (let k = 1; k <= 3; k++) big.push(node(`${parent}.${k}`, parent, k, childLabel(big.find((n) => n.id === parent)!.label, k)));
        parent = `${parent}.1`;
      }
    }
    const t = performance.now();
    expect(flatten(big)).toHaveLength(960);
    expect(performance.now() - t).toBeLessThan(50);
  });
});
