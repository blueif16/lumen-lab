// What /privacy lists of somebody's saved things: each says what it is, a formula as TeX to be drawn, also for things saved
// when their name was still kept as it was typed. And whether there is anything to go to from /courses.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-kept-"));
vi.mock("../../lib/fireworks", () => ({ callModel: () => { throw new Error("tests never call Fireworks"); } }));
const { db, library } = await import("../../lib/db");
const { hasKept, keptOf } = await import("../../lib/account/kept");
const { newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");

it("every saved thing says what it is", async () => {
  const who = (await personFor(newToken())).id;
  expect(await hasKept(who)).toEqual({ asked: false, saved: false });
  const row = (id: string, at: number, title: string, kind: string, widget: unknown) => ({ id, ownerId: who, title, boardId: null, thingId: null, createdAt: at, kind, widget }) as never;
  await db.insert(library).values([
    row("w_formula", 3, "\\frac{a}{b}", "write", { type: "write", kind: "formula", text: "$$\\frac{a}{b}$$" }),
    row("w_drawing", 2, "", "sketch", { type: "sketch", strokes: [{ draw: "line", from: [0, 0], to: [5, 5] }] }),
    row("w_note", 1, "ask **again**", "write", { type: "write", kind: "note", text: "ask **again**" }),
  ]);
  expect((await keptOf(who)).saved).toEqual([
    { id: "w_formula", kind: "formula", title: "a/b", tex: "\\frac{a}{b}" },
    { id: "w_drawing", kind: "sketch", title: "", tex: null },
    { id: "w_note", kind: "note", title: "ask again", tex: null },
  ]);
  expect(await hasKept(who)).toEqual({ asked: false, saved: true });
  expect(await hasKept(null)).toEqual({ asked: false, saved: false });
});
