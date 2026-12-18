import "./setup";
import { describe, expect, it } from "vitest";
import { DAY_MS, mapsPerDay } from "../../lib/roadmap/limits";
import { importedStatus, mayMake, nextStart, opensAt, type UnitClock } from "../../lib/roadmap/store";
import type { UnitStatus } from "../../lib/roadmap/types";

const NOW = 1_800_000_000_000;
const H = 3600_000;
const unit = (n: number, phase: UnitClock["phase"], startedAt: number | null = null): UnitClock => ({ n, phase, startedAt });

describe("when a unit opens", () => {
  it("opens unit 1 at once and the next a day after the one before it was started", () => {
    const units = [unit(1, "imported", NOW - 2 * H), unit(2, "planned"), unit(3, "planned")];
    expect(opensAt(units, 1, NOW)).toBeNull();
    expect(opensAt(units, 2, NOW)).toBe(NOW - 2 * H + DAY_MS);
    // Unit 2 hasn't been started, so unit 3 is a day after the earliest unit 2 can be.
    expect(opensAt(units, 3, NOW)).toBe(NOW - 2 * H + 2 * DAY_MS);
  });
  it("is open once the day has passed", () => {
    const units = [unit(1, "imported", NOW - DAY_MS - 1), unit(2, "planned")];
    expect(opensAt(units, 2, NOW)).toBeNull();
  });
  it("counts from the last time the unit before was started, also when that one failed", () => {
    const units = [unit(1, "imported", NOW - 3 * DAY_MS), unit(2, "failed", NOW - H), unit(3, "planned")];
    expect(opensAt(units, 2, NOW)).toBeNull(); // a failed unit can be tried again at once: its own day came long ago
    expect(opensAt(units, 3, NOW)).toBe(NOW - H + DAY_MS);
  });
  it("counts a day from now for a unit two ahead of one that could be made now", () => {
    const units = [unit(1, "imported", NOW - 3 * DAY_MS), unit(2, "planned"), unit(3, "planned")];
    expect(opensAt(units, 2, NOW)).toBeNull();
    expect(opensAt(units, 3, NOW)).toBe(NOW + DAY_MS);
  });
  it("has no time for a unit that is being made or made", () => {
    const units = [unit(1, "imported", NOW - H), unit(2, "making", NOW)];
    expect(opensAt(units, 2, NOW)).toBeNull();
    expect(opensAt(units, 7, NOW)).toBeNull();
  });
});

describe("may unit n be made", () => {
  const units = (statuses: UnitStatus[], started: (number | null)[]) =>
    statuses.map((status, i) => ({ ...unit(i + 1, status === "ready" ? "imported" : status === "making" ? "making" : status, started[i]), status }));
  const ready = { status: "ready" as const };

  it("says 429 with the time before its day, and yes after it", () => {
    const u = units(["ready", "planned"], [NOW - 2 * H, null]);
    const v = mayMake(ready, u, 2, NOW);
    expect(v).toMatchObject({ ok: false, status: 429, opensAt: NOW - 2 * H + DAY_MS });
    expect(v.ok === false && v.error).toMatch(/Unit 2 opens a day after .* in 22 hours/);
    expect(mayMake(ready, u, 2, NOW + DAY_MS)).toEqual({ ok: true });
  });
  it("keeps the order: a unit waits for the ones before it", () => {
    const u = units(["ready", "planned", "planned"], [NOW - 3 * DAY_MS, null, null]);
    expect(mayMake(ready, u, 3, NOW)).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("unit 2") });
    expect(mayMake(ready, units(["making", "planned"], [NOW, null]), 2, NOW)).toMatchObject({ status: 409 });
  });
  it("refuses a unit that is made or being made, one that doesn't exist, and a map without a plan", () => {
    expect(mayMake(ready, units(["ready"], [NOW]), 1, NOW)).toMatchObject({ status: 409, error: "Unit 1 is already made." });
    expect(mayMake(ready, units(["making"], [NOW]), 1, NOW)).toMatchObject({ status: 409 });
    expect(mayMake(ready, units(["ready"], [NOW]), 2, NOW)).toMatchObject({ status: 404 });
    expect(mayMake({ status: "planning" }, [], 1, NOW)).toMatchObject({ status: 409 });
    expect(mayMake({ status: "failed" }, [], 1, NOW)).toMatchObject({ status: 409 });
  });
  it("lets a failed unit be made again", () => {
    expect(mayMake(ready, units(["failed"], [NOW - H]), 1, NOW)).toEqual({ ok: true });
  });
});

describe("new maps a day", () => {
  it("allows up to the limit in any 24 hours, then says when the oldest of them runs out", () => {
    expect(nextStart([], 3, NOW)).toBeNull();
    expect(nextStart([NOW - 5 * H, NOW - H], 3, NOW)).toBeNull();
    expect(nextStart([NOW - 5 * H, NOW - H, NOW - 2 * H], 3, NOW)).toBe(NOW - 5 * H + DAY_MS);
    expect(nextStart([NOW - 25 * H, NOW - H, NOW - 2 * H], 3, NOW)).toBeNull();
    // Four in the window and a limit of 3: two have to run out.
    expect(nextStart([NOW - 6 * H, NOW - 5 * H, NOW - H, NOW - 2 * H], 3, NOW)).toBe(NOW - 5 * H + DAY_MS);
    expect(nextStart([], 0, NOW)).toBe(NOW + DAY_MS);
  });
  it("is 3 unless the setting says otherwise", () => {
    const before = process.env.LEARNEASE_MAPS_PER_DAY;
    delete process.env.LEARNEASE_MAPS_PER_DAY;
    expect(mapsPerDay()).toBe(3);
    process.env.LEARNEASE_MAPS_PER_DAY = "10";
    expect(mapsPerDay()).toBe(10);
    process.env.LEARNEASE_MAPS_PER_DAY = "lots";
    expect(mapsPerDay()).toBe(3);
    if (before === undefined) delete process.env.LEARNEASE_MAPS_PER_DAY; else process.env.LEARNEASE_MAPS_PER_DAY = before;
  });
});

describe("a unit whose slides are in the import", () => {
  it("is ready once every slide is read and the pack is written, and fails only if none could be read", () => {
    expect(importedStatus(["ready", "failed"], false)).toEqual({ status: "ready" });
    expect(importedStatus(["ready", "ready"], true)).toMatchObject({ status: "making" });
    expect(importedStatus(["failed", "failed"], false)).toMatchObject({ status: "failed", error: expect.any(String) });
    const halfway = importedStatus(["ready", "digesting", "pending", "extracting"], true);
    expect(halfway.status).toBe("making");
    expect(halfway.progress!.done).toBeCloseTo(0.775);
  });
});
