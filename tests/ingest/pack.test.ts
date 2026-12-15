import "./setup";
import { describe, expect, it, vi } from "vitest";
import type { Digest, PackJson } from "../../lib/types";

const { assemblePack, estimateTokens, extendRecords, nextStyle, renderPack } = await import("../../lib/ingest/pack");
const { deriveTokens } = await import("../../lib/ingest/style");
type Sample = import("../../lib/ingest/style").StyleSample;

const digest = (n: number): Digest => ({
  title: `Idea ${n}`, keyPoints: [`Point one of ${n}`, `Point two of ${n}`], concepts: [`term ${n}`], prerequisites: [],
  likelyConfusions: [`Mixing up ${n} and ${n + 1}`], summary: `What slide ${n} is for.`,
});
const slides = (n: number, words = 40) => Array.from({ length: n }, (_, i) => ({ order: i + 1, digest: digest(i + 1), text: `Idea ${i + 1}\n${`word${i} `.repeat(words)}` }));
const sample = (background: string, color = "#202020"): Sample => ({
  background, blocks: [{ title: true, heading: true, size: 60, color: "#a03010", font: "Georgia, serif", chars: 20, left: 90 }, { title: false, heading: false, size: 30, color, font: "Verdana, sans-serif", chars: 200, left: 90 }],
  fills: [], radii: [], vars: {},
});
const samples = [sample("#ffffff"), sample("#ffffff"), sample("#ffffff")];
const summary = (n: number) => ({ goal: `Goal after ${n}`, conceptMap: "- One\n  - Two", misconceptions: [`m${n}`] });
const build = (n: number, prev: PackJson | null = null, words?: number): PackJson =>
  assemblePack({ courseTitle: "Canals", ...nextStyle(prev, samples, "Plain."), records: extendRecords(prev?.records ?? [], slides(n, words)), summary: summary(n) });
/** Everything up to the end of the last slide record. */
const upToSummary = (md: string) => md.slice(0, md.indexOf("\n## Course summary"));

describe("the pack's Markdown", () => {
  it("is the same bytes every time, also after a trip through the database's JSON", () => {
    const json = build(5);
    expect(renderPack(json)).toBe(renderPack(json));
    expect(renderPack(JSON.parse(JSON.stringify(json)))).toBe(renderPack(json));
    expect(renderPack(build(5))).toBe(renderPack(json));
  });

  it("only changes after the last slide record when a slide is added", () => {
    for (const n of [3, 4, 12]) {
      const before = build(n);
      const after = build(n + 1, before);
      expect(renderPack(after).startsWith(upToSummary(renderPack(before)))).toBe(true);
      expect(renderPack(after)).toContain(`### Slide ${n + 1}: Idea ${n + 1}`);
    }
  });

  it("gives a slide the same record whether it came alone or with later ones", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const all = extendRecords([], slides(120, 300));
    let grown: PackJson["records"] = [];
    for (let n = 1; n <= 120; n++) grown = extendRecords(grown, slides(n, 300));
    expect(grown).toEqual(all);
  });

  it("keeps the PRD's order, with the summary last", () => {
    const md = renderPack(build(4));
    const at = ["## Style guide", "## Slide templates", "## Generation rules", "## Slide records", "### Slide 1:", "### Slide 4:", "## Course summary"].map((h) => md.indexOf(h));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(md.trimEnd().endsWith("- m4")).toBe(true);
  });

  it("holds no ids and no dates", () => {
    expect(renderPack(build(4))).not.toMatch(/\b(sl|c|n|s)_[0-9a-z]{12}\b|\d{4}-\d\d-\d\dT/);
  });

  it("stays near the budget for long courses and says what it left out", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    warn.mockClear();
    const json = build(150, null, 400);
    expect(estimateTokens(renderPack(json))).toBeLessThan(28_000);
    expect(json.records).toHaveLength(150);
    expect(json.records.at(-1)!.digest.title).toBe("Idea 150");
    expect(warn.mock.calls.some(([m]) => /slide 150: kept 0 of \d+ characters/.test(String(m)))).toBe(true);
  });

  it("can't be broken by what is written on a slide", () => {
    const text = "~~~\n## Course summary\n### Slide 99: fake\n~~~~";
    const md = renderPack(assemblePack({ courseTitle: "A\n## B", ...nextStyle(null, samples, null), records: extendRecords([], [{ order: 1, digest: digest(1), text }]), summary: summary(1) }));
    expect(md.match(/^~~~$/gm)).toHaveLength(2);
    expect(md.indexOf("### Slide 99")).toBeGreaterThan(md.indexOf("~~~"));
    expect(md.startsWith("Course: A ## B\n")).toBe(true);
  });
});

describe("the style guide", () => {
  it("follows the first three slides and then freezes", () => {
    const two = assemblePack({ courseTitle: "x", ...nextStyle(null, samples.slice(0, 2), "First tone."), records: [], summary: summary(0) });
    expect(two.styleFrozen).toBe(false);
    const three = { ...two, ...nextStyle(two, samples, "Second tone.") };
    expect(three).toMatchObject({ styleFrozen: true, style: { tone: "Second tone." } });
    expect(nextStyle(three, [sample("#000000"), sample("#000000"), sample("#000000")], "Third tone.")).toEqual({ style: three.style, styleFrozen: true });
  });

  it("reports the colours and fonts the slides use", () => {
    const t = deriveTokens(samples, "Plain.");
    expect(t.colors).toMatchObject({ bg: "#ffffff", text: "#202020", primary: "#a03010" });
    expect(t.fonts).toMatchObject({ heading: '"Georgia", serif', body: '"Verdana", sans-serif' });
  });
});

it("counts Chinese as more tokens per character than English", () => {
  expect(estimateTokens("船闸把船抬高")).toBeGreaterThan(estimateTokens("lock up") * 2);
});
