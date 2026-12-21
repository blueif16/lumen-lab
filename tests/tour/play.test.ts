// The tour's session opens in Play, and the student's own choice for their other sessions stays as it was
// (docs/design/tour.md, "1. Listen").
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playInSession, readPlay, savePlay } from "../../lib/client/speech";

let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

describe("Play in one session", () => {
  it("the tour's session is in Play, every other one keeps what they chose", () => {
    savePlay({ play: false, pause: "long", speed: "faster", voice: "iris" });
    playInSession("tour");
    expect(readPlay("tour")).toEqual({ play: true, pause: "long", speed: "faster", voice: "iris" });
    expect(readPlay("other").play).toBe(false);
    expect(readPlay().play).toBe(false);
  });

  it("P in the tour's session switches only that session; the pace, speed and voice count everywhere", () => {
    savePlay({ play: false, pause: "normal", speed: "normal", voice: "hermes" });
    playInSession("tour");
    savePlay({ play: false, pause: "short", speed: "normal", voice: "selene" }, "tour");
    expect(readPlay("tour")).toMatchObject({ play: false, pause: "short", voice: "selene" });
    savePlay({ play: true, pause: "short", speed: "normal", voice: "selene" }, "tour");
    expect(readPlay("tour").play).toBe(true);
    expect(readPlay("other")).toMatchObject({ play: false, pause: "short", voice: "selene" });
  });

  it("a session without its own choice saves for all of them, as before", () => {
    playInSession("tour");
    savePlay({ play: true, pause: "normal", speed: "normal", voice: "hermes" }, "mine");
    expect(readPlay("other").play).toBe(true);
    expect(readPlay("tour").play).toBe(true);
  });
});
