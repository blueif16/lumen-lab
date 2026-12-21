// The board every tour session starts with on slide 2 (lib/tour/board.ts, docs/design/tour.md "Your board").
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-tour-board-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { biology } = await import("../orchestrator/courses");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const store = await import("../../lib/board/store");
const { checkWidget } = await import("../../lib/widgets");
const { BOARD_SLIDE, BOARD_TITLE, LAB_ITEMS, PICTURE_ITEMS, preparedTurn, tourBoard } = await import("../../lib/tour/board");

beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });

describe("the tour's board", () => {
  it("is on slide 2, counted as one turn of his so he's told it's there, and made only once", async () => {
    const s = await lib.createSession("bio");
    const slide = s.nodes.find((n) => n.kind === "trunk" && n.order === BOARD_SLIDE)!;
    const board = (await tourBoard(s.id))!;
    expect(board.title).toBe(BOARD_TITLE);
    expect(board.nodeId).toBe(slide.id);
    expect((await store.boardsOn(s.id, slide.id)).map((b) => b.id)).toEqual([board.id]);
    expect((await store.thingsOn(board.id)).map((t) => t.id)).toEqual(["hh", "hn"]);
    expect((await tourBoard(s.id))!.id).toBe(board.id);
    expect(await store.boardsOn(s.id, slide.id)).toHaveLength(1);
  });

  it("has the 3D heart lab and the picture ready, both passing the widget check", () => {
    const heart = LAB_ITEMS.find((i) => i.type === "widget")!;
    expect(heart.type === "widget" && checkWidget(heart.widget).ok).toBe(true);
    expect(checkWidget(PICTURE_ITEMS[0].widget).ok).toBe(true);
  });

  it("answers the 3D and picture asks at once on its own board only", () => {
    expect(preparedTurn(BOARD_TITLE, "Show me the heart in 3D")?.map((i) => i.type)).toEqual(["widget", "write", "say"]);
    expect(preparedTurn(BOARD_TITLE, "can I see a 3d model")?.[0]).toMatchObject({ id: "heart" });
    expect(preparedTurn(BOARD_TITLE, "Show me a picture of the heart")?.[0]).toMatchObject({ id: "pic" });
    expect(preparedTurn(BOARD_TITLE, "why does the left side pump harder?")).toBeNull();
    expect(preparedTurn("Another board", "Show me the heart in 3D")).toBeNull();
  });
});
