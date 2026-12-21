// lib/jobs/run.ts: a compiled workflow is started in the World; one that isn't runs here, except on Vercel.
import { afterEach, describe, expect, it, vi } from "vitest";

const started: { id: string; args: unknown[] }[] = [];
const statuses = new Map<string, string>();
vi.mock("workflow/api", () => ({
  start: async (flow: { workflowId: string }, args: unknown[]) => {
    started.push({ id: flow.workflowId, args });
    return { runId: `wrun_${started.length}` };
  },
  getRun: (runId: string) => ({
    get status() {
      const s = statuses.get(runId);
      return s ? Promise.resolve(s) : Promise.reject(Object.assign(new Error("no such run"), { name: "WorkflowRunNotFoundError" }));
    },
  }),
}));

const { isRunning, launch, runsSettled } = await import("../../lib/jobs/run");

afterEach(() => {
  vi.unstubAllEnvs();
  started.length = 0;
});

describe("a run", () => {
  it("of a compiled workflow is started in the World, and is running until the World says it's over", async () => {
    const flow = Object.assign(async (a: string) => void a, { workflowId: "workflow//./lib/x//flow" });
    const id = await launch(flow, ["a"]);
    expect(started).toEqual([{ id: "workflow//./lib/x//flow", args: ["a"] }]);
    statuses.set(id, "running");
    expect(await isRunning(id)).toBe(true);
    statuses.set(id, "failed");
    expect(await isRunning(id)).toBe(false);
    expect(await isRunning("wrun_gone")).toBe(false);
  });

  it("of a workflow that isn't compiled runs here in the background, where tests and scripts run", async () => {
    let finish!: () => void;
    const held = new Promise<void>((r) => { finish = r; });
    const id = await launch(async () => { await held; }, []);
    expect(id).toMatch(/^inline_/);
    expect(await isRunning(id)).toBe(true);
    finish();
    await runsSettled();
    expect(await isRunning(id)).toBe(false);
    expect(started).toEqual([]);
  });

  it("is never run in-process on Vercel: a workflow that isn't compiled there is an error", async () => {
    vi.stubEnv("VERCEL", "1");
    await expect(launch(async function plain() {}, [])).rejects.toThrow("plain isn't a compiled workflow");
  });
});
