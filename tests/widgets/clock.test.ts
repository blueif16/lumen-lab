// A slow widget isn't a broken one: it is late first, and has failed only when it never answers.
import { describe, expect, it } from "vitest";
import { PATIENCE, PATIENCE_3D, readyClock } from "../../components/widget/clock";

const run = (patience: typeof PATIENCE, seconds: number) => {
  const tick = readyClock(patience);
  return Array.from({ length: seconds * 10 }, (_, i) => [i / 10 + 0.1, tick(100)] as const).filter(([, said]) => said).map(([at, said]) => [Math.round(at * 10) / 10, said]);
};

describe("how long a widget may take", () => {
  it("says it's late once, and that it failed once, much later", () => {
    expect(run(PATIENCE, 60)).toEqual([[4, "late"], [20, "failed"]]);
    expect(run(PATIENCE_3D, 60)).toEqual([[10, "late"], [40, "failed"]]);
  });
  it("says nothing about one that is ready in the usual time", () => {
    expect(run(PATIENCE, 3)).toEqual([]);
  });
});
