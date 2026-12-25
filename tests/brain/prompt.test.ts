// The board's part of the prompt: built from the session's untouched, the same bytes every time, only added to at its end,
// and written for any subject.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { biology, history } from "../orchestrator/courses";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-board-prompt-"));
const { boardSystem, boardUser, getBoardMd } = await import("../../lib/prompts/board");
const { getP0 } = await import("../../lib/prompts/build");
const { WIDGET_KIT_MD } = await import("../../lib/widgets");
const { IMAGE_GUIDE_MD } = await import("../../lib/images/guide");
const { WIDGET_KINDS } = await import("../../lib/board/types");
const { inputLine, itemLine } = await import("../../lib/board/log");

const session = "# LearnEase\n\n(P0)\n\n# Course pack\n\n(P1)\n\n# Session path\n\n- a line\n";

describe("the board's system prompt", () => {
  it("is the session's prompt untouched, then the board's part, byte for byte the same each time", () => {
    const bytes = (s: string) => Buffer.from(s).toString("hex");
    expect(bytes(boardSystem(session, ""))).toBe(bytes(boardSystem(session, "")));
    expect(boardSystem(session, "").startsWith(`${session}\n\n# Board\n\n${getBoardMd()}\n\n${WIDGET_KIT_MD.trim()}\n\n${IMAGE_GUIDE_MD.trim()}\n\n## On the board so far\n\n`)).toBe(true);
  });

  it("keeps everything before the log when the log grows", () => {
    let log = "", before = boardSystem(session, log);
    const lines = [
      inputLine(1, { source: "open", text: "Why it rains" }),
      itemLine({ type: "say", text: "First.", at: null, face: "attentive", turn: 1, seq: 1, sayId: "t1.1" }),
      inputLine(2, { source: "voice", text: "why?\nreally", cut: true }),
    ];
    for (const line of lines) {
      log += line;
      const after = boardSystem(session, log);
      expect(after).toBe(before + line);
      before = after;
    }
    expect(lines[2]).toBe('- Turn 2. The student said out loud (written down by a machine, so a word can be wrong): "why? really", cutting you off while you were still talking.\n');
  });

  it("says of every kind of widget when it helps, so that he chooses among all of them", () => {
    const kinds = getBoardMd().split("## Widgets\n")[1].split("\n\n**`widget`**")[0];
    for (const kind of WIDGET_KINDS) expect(kinds).toMatch(new RegExp(`^- \`${kind}\`: `, "m"));
    // The nine forms of a question, by the words their guide has for them.
    for (const form of ["pick one", "pick all that fit", "order", "match", "type it", "set a number", "fill gaps", "point at", "find the mistake"]) {
      expect(kinds.toLowerCase()).toContain(form);
      expect(WIDGET_KIT_MD.toLowerCase()).toContain(form);
    }
  });

  it("says that a drawing can be saved for them as well, his and theirs", () => {
    expect(getBoardMd().split("\n").find((l) => l.includes('"type": "save"'))).toMatch(/a widget, a drawing, yours or theirs, or something you wrote/);
  });

  it("names nothing from a course and no ids of ours, so it works for any subject", () => {
    const own = (getBoardMd() + boardSystem("", "")).toLowerCase();
    const terms = [...biology.slides, ...history.slides].flatMap((s) => s.digest.concepts.map((c) => c.toLowerCase()));
    expect(terms.filter((t) => own.includes(t))).toEqual([]);
    expect(own).not.toMatch(/\b(b|c|sl|s|n|e|a|call)_[0-9a-z]{12}\b/);
  });

  it("is reached from P0, which knows the role and the act", () => {
    const p0 = getP0();
    expect(p0).toContain("`ROLE: board`");
    expect(p0).toMatch(/\{"type": "board", "board": "new", "layout": "full", "topic": /);
    expect(getBoardMd()).toMatch(/^This part is for `ROLE: board`/);
  });
});

describe("the user message of a turn", () => {
  const base = { turn: 1, title: "Why it rains", slide: "3", lang: null, layout: "full" as const, selection: null, things: [], wishes: null };

  it("starts with the role and ends with the language", () => {
    const user = boardUser({ ...base, input: { source: "open", text: "Why it rains" } });
    expect(user.split("\n")[0]).toBe("ROLE: board");
    expect(user).toContain('The board has just been opened for this: "Why it rains"');
    expect(user).toContain("On the board now:\n(nothing yet)");
    expect(user.split("\n").at(-1)).toBe("Speak and write in the language of what the board is for, also when the course is in another one.");
  });

  it("says a board opened with no words is one he hasn't been told the purpose of, and only later that it was opened again", () => {
    expect(boardUser({ ...base, input: { source: "open", text: null } })).toContain("\n\nThe board has just been opened, without saying what for.\n\n");
    expect(boardUser({ ...base, turn: 4, input: { source: "open", text: null } })).toContain("\n\nThe board has just been opened again.\n\n");
  });

  it("falls back on the board's language, or the slide's, when nothing was said", () => {
    const user = boardUser({ ...base, lang: "de", layout: "half", input: { source: "option", text: null }, wishes: "Go slowly." });
    expect(user).toContain("Layout: half (the slide is in view on the left).");
    expect(user).toContain("The student pressed a button.\n");
    expect(user).toMatch(/What this student wishes\..*:\nGo slowly\.\n\nSpeak and write in the language you have used on this board, or else that of slide 3 \("de"\)\.$/);
  });
});
