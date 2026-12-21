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
const { BOARD_ITEMS, BOARD_SLIDE, BOARD_TITLE, tourBoard } = await import("../../lib/tour/board");

beforeAll(() => { seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });

describe("the tour's board", () => {
  it("is on slide 2, counted as one turn of his so he's told it's there, and made only once", () => {
    const s = lib.createSession("bio");
    const slide = s.nodes.find((n) => n.kind === "trunk" && n.order === BOARD_SLIDE)!;
    const board = tourBoard(s.id)!;
    expect(board.title).toBe(BOARD_TITLE);
    expect(board.nodeId).toBe(slide.id);
    expect(store.boardsOn(s.id, slide.id).map((b) => b.id)).toEqual([board.id]);
    expect(store.thingsOn(board.id).map((t) => t.id)).toEqual(["hh", "heart", "hn"]);
    expect(tourBoard(s.id)!.id).toBe(board.id);
    expect(store.boardsOn(s.id, slide.id)).toHaveLength(1);
  });

  it("holds the 3D heart lab as a widget that passes the widget check", () => {
    const heart = BOARD_ITEMS.find((i) => i.type === "widget")!;
    expect(heart.type === "widget" && checkWidget(heart.widget).ok).toBe(true);
  });
});
