// "Press Play and I'll start." is for somebody who has never started him, and for nobody after that (docs/TEACHING.md, "Play mode").
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasStarted, noteStarted } from "../../lib/client/speech";

afterEach(() => vi.unstubAllGlobals());

describe("whether they have started him before", () => {
  it("not in a new browser, and from the first time on always", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    expect(hasStarted()).toBe(false);
    noteStarted();
    expect(hasStarted()).toBe(true);
  });

  it("where nothing can be kept, nobody is told the same thing on every slide", () => {
    const refuse = () => { throw new Error("private"); };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse });
    expect(noteStarted).not.toThrow();
    expect(hasStarted()).toBe(true);
  });
});
