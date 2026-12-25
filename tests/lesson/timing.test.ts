// His words and the moment each is said: our own text against what a recognizer heard in his recorded voice.
import { describe, expect, it } from "vitest";
import { alignWords, isEcho, partsOf, sentenceStart, speakable, tokensOf, wordAt, type Heard } from "../../lib/lesson/timing";

const wordsOf = (text: string) => tokensOf(text).map((t) => text.slice(t.from, t.to));
/** What a recognizer says for these words, one after the other, 0.3 s each after a short silence. */
const heard = (words: string, from = 0.2, each = 0.3): Heard[] => words.split(" ").map((word, i) => ({ word, start: from + i * each, end: from + (i + 1) * each }));
const near = (a: { start: number; end: number }, b: { start: number; end: number }) => {
  expect(a.start).toBeCloseTo(b.start);
  expect(a.end).toBeCloseTo(b.end);
};
const isInOrder = (times: { start: number; end: number }[]) => times.every((t, i) => t.end >= t.start && (!i || t.start >= times[i - 1].end - 1e-9));

describe("words and sentences", () => {
  it("cuts on spaces, keeps punctuation on its word, and makes each Chinese or Japanese character a word", () => {
    expect(wordsOf("A VLA is a model, really.")).toEqual(["A", "VLA", "is", "a", "model,", "really."]);
    expect(wordsOf("VLA模型很大。")).toEqual(["VLA", "模", "型", "很", "大。"]);
  });

  it("knows where each sentence starts, counted in words, and where to go on after a cut", () => {
    const text = "First one here. Then the second! And a third?";
    expect(partsOf(text).map((p) => [p.from, p.to, p.text])).toEqual([[0, 3, "First one here."], [3, 6, "Then the second!"], [6, 9, "And a third?"]]);
    expect([0, 2, 3, 5, 8].map((w) => sentenceStart(text, w))).toEqual([0, 0, 3, 3, 6]);
    expect(sentenceStart("机器人看见了。然后它动了。", 9)).toBe(6);
  });

  it("reads a gap as a pause and leaves the marks of Markdown and TeX out", () => {
    expect(speakable("The ___ makes **bread** rise.")).toBe("The … makes bread rise.");
    expect(speakable("Set `dt_max` to $x_1$")).toBe("Set dtmax to x1");
  });
});

describe("when each word is said", () => {
  it("gives every word the time it was heard when the recognizer heard the same words", () => {
    const ours = wordsOf("The robot sees the scene.");
    const { times, matched } = alignWords(ours, heard("the robot sees the scene"), 2);
    expect(matched).toBe(5);
    near(times[1]!, { start: 0.5, end: 0.8 });
    expect(times.at(-1)!.end).toBeCloseTo(1.7);
  });

  it("puts a number written in digits where its spoken words were", () => {
    const ours = wordsOf("It costs 1,200 dollars.");
    const { times, matched } = alignWords(ours, heard("it costs one thousand two hundred dollars"), 3);
    expect(matched).toBe(3);
    // "one thousand two hundred" took from 0.8 to 2.0.
    expect(times[2].start).toBeCloseTo(0.8);
    expect(times[2].end).toBeCloseTo(2.0);
    near(times[3]!, { start: 2.0, end: 2.3 });
  });

  it("shares the time between its neighbours for a word that wasn't heard", () => {
    const ours = wordsOf("The robot sees the messy scene.");
    const { times, matched } = alignWords(ours, heard("the robot sees the scene"), 2);
    expect(matched).toBe(5);
    // Nothing was left for "messy" between "the" and "scene", so it's squeezed in where it belongs and nothing goes backwards.
    expect(times[4].start).toBeGreaterThanOrEqual(times[3].end - 1e-9);
    expect(times[4].end).toBeLessThanOrEqual(times[5].start + 1e-9);
    expect(isInOrder(times)).toBe(true);
  });

  it("doesn't let a short word take the place of the next one", () => {
    // Heard on Dec 20: "joint state q" came back as "droids stay queue".
    const ours = wordsOf("the joint state q records where");
    const { times } = alignWords(ours, heard("the droids stay queue records where"), 2);
    near(times[4]!, { start: 1.4, end: 1.7 });
    expect(times[3].end).toBeCloseTo(1.4);
  });

  it("matches a word that was heard as two, and spelling that differs a little", () => {
    const ours = wordsOf("A vision-language model in colour.");
    const { times, matched } = alignWords(ours, heard("a vision language model in color"), 2);
    expect(matched).toBe(5);
    near(times[1]!, { start: 0.5, end: 1.1 });
    near(times[4]!, { start: 1.7, end: 2.0 });
  });

  it("spreads the words over the recording when nothing was heard, and copes with Chinese heard as whole words", () => {
    const none = alignWords(wordsOf("Nothing came back at all."), [], 2.5);
    expect(none.matched).toBe(0);
    expect(none.times[0].start).toBe(0);
    expect(none.times.at(-1)!.end).toBeCloseTo(2.5);
    expect(isInOrder(none.times)).toBe(true);
    const zh = alignWords(wordsOf("机器人看见了。"), [{ word: "机器人", start: 0.1, end: 0.7 }, { word: "看见", start: 0.7, end: 1.1 }, { word: "了", start: 1.1, end: 1.3 }], 1.5);
    expect(zh.matched).toBe(6);
    expect(zh.times[1].start).toBeCloseTo(0.3);
    near(zh.times.at(-1)!, { start: 1.1, end: 1.3 });
  });

  it("finds the word being said at a moment", () => {
    const times = [{ start: 0.2, end: 0.5 }, { start: 0.5, end: 0.9 }];
    expect([0, 0.2, 0.6, 3].map((t) => wordAt(times, t))).toEqual([-1, 0, 1, 1]);
  });
});

describe("his own voice from the speakers", () => {
  it("is what he's saying, in order; the student says a word of their own", () => {
    const saying = "A VLA is a vision-language model that also writes motor commands.";
    expect(isEcho("vla is a vision", saying)).toBe(true);
    expect(isEcho("writes motor commands", saying)).toBe(true);
    expect(isEcho("what is a VLA", saying)).toBe(false);
    expect(isEcho("commands motor", saying)).toBe(false);
    expect(isEcho("", saying)).toBe(false);
  });
});
