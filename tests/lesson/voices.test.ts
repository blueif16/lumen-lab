// The voice the student chooses for him (Settings → Play): only ours are ever spoken with, in every language that has a voice,
// and what the browser kept or the page sent that isn't one of ours is the default.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_VOICE, SPOKEN, VOICE_IDS, VOICES, voiceFor, voiceIdOf, type VoiceId } from "../../lib/voices";
import { speechRequestSchema, type SpeechStreamEvent } from "../../lib/types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-voices-"));
process.env.LEARNEASE_DATA_DIR = dir;
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const { speak } = await import("../../lib/speech");
const { storage } = await import("../../lib/storage");
const { readPlay, savePlay } = await import("../../lib/client/speech");

/** A line, and everything that was sent for it. */
async function said(text: string, lang: string, choice?: VoiceId) {
  const events: SpeechStreamEvent[] = [];
  await speak(text, lang, (e) => events.push(e), choice);
  return { events, voice: events[0].type === "voice" ? events[0].voice : undefined };
}

/** The languages Aura-2 has are on it, but for Cole's English; Flux has the others. */
const AURA = ["en", "es", "de", "fr", "it", "nl", "ja"];

describe("choosing a voice", () => {
  it("knows our five and takes the default for anything else", () => {
    expect(VOICE_IDS).toEqual(["cole", "hermes", "aries", "selene", "iris"]);
    expect(DEFAULT_VOICE).toBe("cole");
    for (const id of VOICE_IDS) expect(voiceIdOf(id)).toBe(id);
    for (const other of ["arcas", "Hermes", " iris", "aura-2-iris-en", "", "__proto__", "toString", null, undefined, 3, {}, ["iris"]]) {
      expect(voiceIdOf(other)).toBe("cole");
    }
  });

  it("gives each choice a voice in every language, of the right model and in that language", () => {
    for (const id of VOICE_IDS) {
      expect(Object.keys(VOICES[id]).sort()).toEqual([...SPOKEN].sort());
      for (const lang of SPOKEN) {
        const voice = voiceFor(lang, id)!;
        expect(voice).toMatch(new RegExp(`^${AURA.includes(lang) && !(id === "cole" && lang === "en") ? "aura-2" : "flux"}-[a-z]+-${lang}$`));
      }
    }
  });

  it("speaks English in the five voices we chose, and Cole has Hermes's voices in the other languages", () => {
    expect(VOICE_IDS.map((id) => voiceFor("en", id))).toEqual(["flux-cole-en", "aura-2-hermes-en", "aura-2-aries-en", "aura-2-selene-en", "aura-2-iris-en"]);
    expect(VOICES.cole).toEqual({ ...VOICES.hermes, en: "flux-cole-en" });
    expect(voiceFor("es", "iris")).toBe("aura-2-selena-es");
    expect(voiceFor("zh", "aries")).toBe("flux-jie-zh");
  });

  it("a choice we don't know is the default in every language, and a language without a voice has none", () => {
    for (const lang of SPOKEN) {
      expect(voiceFor(lang, "nobody")).toBe(VOICES.cole[lang]);
      expect(voiceFor(lang)).toBe(VOICES.cole[lang]);
    }
    for (const lang of ["uk", "xx", "", "EN", "constructor"]) expect(voiceFor(lang, "iris")).toBeNull();
  });
});

describe("what the page sends", () => {
  const line = { lessonId: "l1", stepId: "s1", part: "say" };
  it("keeps one of ours, leaves a missing one out, and turns anything else into the default", () => {
    expect(speechRequestSchema.parse({ ...line, voice: "selene" }).voice).toBe("selene");
    expect(speechRequestSchema.parse(line).voice).toBeUndefined();
    for (const voice of ["aura-2-zeus-en", "zeus", 7, null]) expect(speechRequestSchema.parse({ ...line, voice }).voice).toBe("cole");
  });
});

describe("what this browser keeps", () => {
  afterEach(() => vi.unstubAllGlobals());
  const kept = (value: unknown) => {
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify(value), setItem: () => {} });
    return readPlay();
  };
  it("keeps the voice they chose, and an unknown or missing one is the default", () => {
    expect(kept({ play: true, pause: "short", speed: "faster", voice: "iris" })).toEqual({ play: true, pause: "short", speed: "faster", voice: "iris" });
    expect(kept({ play: false, voice: "arcas" }).voice).toBe("cole");
    expect(kept({ play: false }).voice).toBe("cole");
  });
  it("takes Hermes for a choice only since he isn't the default: before that he was kept along with every other setting", () => {
    expect(kept({ play: true, pause: "short", voice: "hermes" })).toMatchObject({ pause: "short", voice: "cole" });
    let value = "";
    vi.stubGlobal("localStorage", { getItem: () => value || null, setItem: (_: string, v: string) => { value = v; } });
    savePlay({ play: true, pause: "normal", speed: "normal", voice: "hermes" });
    expect(readPlay()).toEqual({ play: true, pause: "normal", speed: "normal", voice: "hermes" });
  });
});

describe("speaking a line", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  /** A pretend Deepgram: what it was asked to say, and in which voice. */
  const deepgram = () => {
    const asked: string[] = [];
    vi.stubEnv("DEEPGRAM_API_KEY", "x");
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      if (url.includes("/speak")) return new Response(new Uint8Array(6000));
      return Response.json({ metadata: { duration: 1 }, results: { channels: [{ alternatives: [{ words: [] }] }] } });
    });
    return asked;
  };
  const voiceIn = (url: string) => new URL(url).searchParams.get("model");

  it("records in the voice chosen, and in the default without one", async () => {
    const asked = deepgram();
    expect((await said("This one is Iris.", "en", "iris")).voice).toBe("aura-2-iris-en");
    expect((await said("This one is the default.", "en")).voice).toBe("flux-cole-en");
    expect((await said("Это Полина.", "ru", "iris")).voice).toBe("flux-polina-ru");
    const speaks = asked.filter((u) => u.includes("/speak"));
    expect(speaks.map(voiceIn)).toEqual(["aura-2-iris-en", "flux-cole-en", "flux-polina-ru"]);
    expect(speaks[2]).toContain("/v2/speak");
  });

  it("never speaks in a voice that isn't ours, even when the caller's types are bypassed", async () => {
    const asked = deepgram();
    const spoken = await said("Someone asked for Zeus.", "en", "aura-2-zeus-en" as never);
    expect(spoken.voice).toBe("flux-cole-en");
    expect(asked.filter((u) => u.includes("/speak")).map(voiceIn)).toEqual(["flux-cole-en"]);
  });

  it("keeps each voice's recording apart: the same words in another voice are recorded again", async () => {
    const asked = deepgram();
    await said("The same words twice.", "en", "aries");
    await said("The same words twice.", "en", "aries");
    await said("The same words twice.", "en", "selene");
    expect(asked.filter((u) => u.includes("/speak")).map(voiceIn)).toEqual(["aura-2-aries-en", "aura-2-selene-en"]);
  });

  it("records a line again when another server's sound came to lie beside its times, and then keeps it", async () => {
    const asked = deepgram(), speaks = () => asked.filter((u) => u.includes("/speak")).length, words = "Two servers said this at once.";
    await said(words, "en", "aries");
    const name = createHash("sha256").update(`aura-2-aries-en\n${words}`).digest("hex").slice(0, 32);
    await storage().put(`speech/${name}.mp3`, new Uint8Array(4800));
    await said(words, "en", "aries");
    expect(speaks()).toBe(2);
    await said(words, "en", "aries");
    expect(speaks()).toBe(2);
    // One from before the times knew their sound stays as it is.
    const old = JSON.parse((await storage().get(`speech/${name}.json`))!.toString());
    delete old.bytes;
    await storage().put(`speech/${name}.json`, JSON.stringify(old));
    await said(words, "en", "aries");
    expect(speaks()).toBe(2);
  });

  /** A pretend Deepgram whose sound comes when the test says so. */
  const slowly = () => {
    let sound!: ReadableStreamDefaultController<Uint8Array>;
    const asked = { speak: 0, listen: 0 };
    vi.stubEnv("DEEPGRAM_API_KEY", "x");
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("/speak")) {
        asked.speak++;
        return new Response(new ReadableStream<Uint8Array>({ start(c) { sound = c; } }));
      }
      asked.listen++;
      return Response.json({ metadata: { duration: 0.9 }, results: { channels: [{ alternatives: [{ words: [{ word: "slow", start: 0.1, end: 0.4 }, { word: "words", start: 0.5, end: 0.8 }] }] }] } });
    });
    return { asked, begun: () => vi.waitFor(() => expect(sound).toBeDefined()), piece: (n: number) => sound.enqueue(new Uint8Array(n).fill(7)), close: () => sound.close(), breaks: () => sound.error(new Error("cut")) };
  };
  const kinds = (events: SpeechStreamEvent[]) => events.map((e) => e.type);

  it("sends the sound while it's still being recorded, and the real times once it has been heard back", async () => {
    const deep = slowly();
    const events: SpeechStreamEvent[] = [];
    const all = speak("Slow words.", "en", (e) => events.push(e));
    // The words have times at once, before there is any sound.
    expect(events).toMatchObject([{ type: "voice", voice: "flux-cole-en", clips: [{ from: 0, words: [{}, {}] }] }]);
    await deep.begun();
    deep.piece(100);
    await vi.waitFor(() => expect(kinds(events)).toEqual(["voice", "sound"]));
    expect(deep.asked.listen).toBe(0);
    // Someone who asks for the same sentence now gets its sound from the start, from the same recording.
    const second: SpeechStreamEvent[] = [];
    const also = speak("Slow words.", "en", (e) => second.push(e));
    await vi.waitFor(() => expect(kinds(second)).toEqual(["voice", "sound"]));
    deep.piece(50);
    deep.close();
    await Promise.all([all, also]);
    expect(kinds(events)).toEqual(["voice", "sound", "sound", "whole", "times", "done"]);
    expect(events[4]).toEqual({ type: "times", clip: 0, words: [{ start: 0.1, end: 0.4 }, { start: 0.5, end: 0.8 }], duration: 0.9 });
    expect(kinds(second)).toEqual(kinds(events));
    expect(deep.asked).toEqual({ speak: 1, listen: 1 });
  });

  it("finishes and keeps the recording also when they leave in the middle of it", async () => {
    const deep = slowly();
    const all = speak("Nobody hears this.", "en", () => { throw new Error("closed"); });
    await deep.begun();
    deep.piece(100);
    deep.close();
    await all;
    // Kept in a moment, and then it comes from what was kept: Deepgram isn't asked again.
    await vi.waitFor(() => expect(fs.readdirSync(path.join(dir, "speech")).filter((f) => f.endsWith(".json")).some((f) => fs.readFileSync(path.join(dir, "speech", f), "utf8").includes("Nobody hears this"))).toBe(true));
    expect(kinds((await said("Nobody hears this.", "en")).events).sort()).toEqual(["done", "sound", "times", "voice", "whole"]);
    expect(deep.asked.speak).toBe(1);
  });

  it("says a sentence failed when its sound breaks off, and keeps nothing of it", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const deep = slowly();
    const events: SpeechStreamEvent[] = [];
    const all = speak("This one breaks.", "en", (e) => events.push(e));
    await deep.begun();
    deep.piece(100);
    await vi.waitFor(() => expect(events).toHaveLength(2));
    deep.breaks();
    await all;
    expect(kinds(events)).toEqual(["voice", "sound", "failed", "done"]);
    deepgram();
    expect(kinds((await said("This one breaks.", "en")).events)).toContain("whole");
    quiet.mockRestore();
  });

  it("has no sound for a language without a voice", async () => {
    const asked = deepgram();
    expect((await said("Привіт.", "uk")).events).toEqual([{ type: "voice", lang: "uk", voice: null, clips: [] }, { type: "done" }]);
    expect(asked).toEqual([]);
  });
});
