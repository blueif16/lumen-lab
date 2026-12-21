import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { LessonStep, Target } from "../../lib/types";
import { biology, history } from "./courses";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-prompts-"));
const { seedCourse } = await import("./seed");
const { assembleSystem, answerLine, buildSystem, liveUser, oneLine, slideLine } = await import("../../lib/prompts/build");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");

const at = (p2: string, sessionId = "s1") => buildSystem({ sessionId, courseId: "bio", packVersion: 1, p2 });
const line = slideLine({ label: "3.a", title: "T", summary: "S", question: null, preset: "example" });

describe("the system prompt", () => {
  let markdown = "";
  beforeAll(async () => {
    markdown = (await seedCourse("bio", biology, SLIDE_TEMPLATES_MD)).markdown;
    await seedCourse("his", history, SLIDE_TEMPLATES_MD);
  });

  it("is byte-identical when built twice, from memory or from scratch", async () => {
    const bytes = (s: string) => Buffer.from(s).toString("hex");
    expect(bytes(await at(""))).toBe(bytes(await at("")));
    expect(bytes(await at("", "s2"))).toBe(bytes(await at("", "s1")));
    expect(bytes(assembleSystem(markdown, line))).toBe(bytes(await at(line)));
  });

  it("keeps everything before it when the session path grows", async () => {
    let p2 = "", before = await at(p2);
    for (const add of [line, answerLine({ label: "3", selection: "a\nb", text: "**Yes.**\n\nIt does.", question: "Does it?", preset: null }), line]) {
      p2 += add;
      const after = await at(p2);
      expect(after).toBe(before + add);
      expect(after).toBe(assembleSystem(markdown, p2));
      before = after;
    }
  });

  it("holds the pack untouched, and no ids or dates of its own", async () => {
    const system = await at("");
    expect(system).toContain(markdown);
    const own = system.replace(markdown, "");
    expect(own).not.toMatch(/\b(c|sl|s|n|e|a|call)_[0-9a-z]{12}\b/);
    expect(own).not.toMatch(/\b20\d\d-\d\d|\d{13}\b/);
  });

  it("names nothing from a course, so the instructions work for any subject", () => {
    const own = assembleSystem("", "").toLowerCase();
    const terms = [...biology.slides, ...history.slides].flatMap((s) => s.digest.concepts.map((c) => c.toLowerCase()));
    expect(terms.filter((t) => own.includes(t))).toEqual([]);
  });

  it("starts the user message with the role, and names a thing from an earlier step by the number it has now", () => {
    const cell: Target = { n: 7, kind: "box", text: "Cell" };
    const step: LessonStep = { id: "s1", detour: false, say: "Water goes in.", move: "ring", at: 2, to: null, face: "attentive", pace: "press", check: null, anchors: [{ ...cell, n: 2 }] };
    const user = liveUser({
      label: "4.b", title: "T", next: null, madeFor: null, lang: null, wishes: "Go slowly.\nRemembered: Likes drawings.", ask: { source: "popover", selection: { kind: "slide", bbox: null, text: "" }, question: "Why?" },
      selectionText: "", wants: null, pictured: null, targets: [cell], playing: false, formats: ["points"], off: ["order"],
      soFar: { lesson: null, after: null, current: { ...step, act: { type: "choose", options: [{ label: "In", right: true, reply: "Yes." }, { label: "Out", right: false, reply: "No." }] }, did: 'they picked "Out", which is wrong' }, before: [], ahead: [] },
    });
    expect(user.split("\n")[0]).toBe("ROLE: live");
    expect(user).toContain('"Slide 4.b"');
    expect(user).toContain('- Water goes in. [at: 7 Cell] [it asks them to pick: "In", "Out". Right: "In". Then they picked "Out", which is wrong]');
    expect(user).toContain('switched off: order ("Put in order")');
    expect(user).toMatch(/What this student wishes\..*:\nGo slowly\.\nRemembered: Likes drawings\.\n/);
  });
});

describe("session path lines", () => {
  it("stay on one line each", () => {
    expect(slideLine({ label: "3.a", title: "A\nB", summary: "C\n\nD", question: 'Why "x"?\nAnd y?', preset: null }))
      .toBe('- Slide 3.a "A B": C D (student asked "Why "x"? And y?")\n');
    expect(answerLine({ label: "3", selection: "a\nb", text: "# **Yes**\n\nIt `does`.", question: null, preset: "why" }))
      .toBe('- On slide 3 the student pressed "why" about "a b". Answered: Yes It does.\n');
  });
  it("are cut at a word, or at a character without spaces", () => {
    expect(oneLine("one two three four", 12)).toBe("one two…");
    expect(oneLine("一二三四五六七八", 5)).toBe("一二三四…");
    expect(oneLine("short", 5)).toBe("short");
  });
});
