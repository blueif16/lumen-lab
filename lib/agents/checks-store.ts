// What was checked, in the database (`checks`): what was found, what became of it and what it cost.
import { checks, db } from "../db";
import type { Cost } from "./check";

/** Whether slides made in a lesson are looked at (./second-look.ts). LEARNEASE_SECOND_LOOK=off switches it off. Tests that aren't about it run without it: it opens a browser. */
export const looksOn = () => (process.env.LEARNEASE_SECOND_LOOK ?? (process.env.VITEST ? "off" : "on")) !== "off";

type Row = Omit<typeof checks.$inferInsert, "id" | "createdAt" | "calls" | "tokensIn" | "tokensOut" | "ms">;

/** Never throws: a record that couldn't be kept is no reason for the student to go without the slide. */
export async function saveCheck(row: Row, cost: Cost): Promise<void> {
  try {
    await db.insert(checks).values({ ...row, ...cost, createdAt: Date.now() });
  } catch (e) {
    console.error(`the check of ${row.about ?? row.kind} wasn't kept:`, (e as Error).message);
  }
}
