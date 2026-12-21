// The voice the student chooses for him (Settings → Play): only ours are ever spoken with, in every language that has a voice,
// and what the browser kept or the page sent that isn't one of ours is the default.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_VOICE, SPOKEN, VOICE_IDS, VOICES, voiceFor, voiceIdOf } from "../../lib/voices";
import { speechRequestSchema } from "../../lib/types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-voices-"));
process.env.LEARNEASE_DATA_DIR = dir;
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const { speak } = await import("../../lib/speech");
const { readPlay } = await import("../../lib/client/speech");

/** Aura-2 records about twice as fast, so the languages it has stay on it; Flux has the others. */
const AURA = ["en", "es", "de", "fr", "it", "nl", "ja"];

describe("choosing a voice", () => {
  it("knows our four and takes the default for anything else", () => {
    expect(VOICE_IDS).toEqual(["hermes", "aries", "selene", "iris"]);
    expect(DEFAULT_VOICE).toBe("hermes");
    for (const id of VOICE_IDS) expect(voiceIdOf(id)).toBe(id);
    for (const other of ["arcas", "Hermes", " iris", "aura-2-iris-en", "", "__proto__", "toString", null, undefined, 3, {}, ["iris"]]) {
      expect(voiceIdOf(other)).toBe("hermes");
    }
  });

  it("gives each choice a voice in every language, of the right model and in that language", () => {
    for (const id of VOICE_IDS) {
      expect(Object.keys(VOICES[id]).sort()).toEqual([...SPOKEN].sort());
      for (const lang of SPOKEN) {
        const voice = voiceFor(lang, id)!;
        expect(voice).toMatch(new RegExp(`^${AURA.includes(lang) ? "aura-2" : "flux"}-[a-z]+-${lang}$`));
      }
    }
  });

  it("speaks English in the four voices we chose", () => {
    expect(VOICE_IDS.map((id) => voiceFor("en", id))).toEqual(["aura-2-hermes-en", "aura-2-aries-en", "aura-2-selene-en", "aura-2-iris-en"]);
    expect(voiceFor("es", "iris")).toBe("aura-2-selena-es");
    expect(voiceFor("zh", "aries")).toBe("flux-jie-zh");
  });

  it("a choice we don't know is the default in every language, and a language without a voice has none", () => {
    for (const lang of SPOKEN) {
      expect(voiceFor(lang, "nobody")).toBe(VOICES.hermes[lang]);
      expect(voiceFor(lang)).toBe(VOICES.hermes[lang]);
    }
    for (const lang of ["uk", "xx", "", "EN", "constructor"]) expect(voiceFor(lang, "iris")).toBeNull();
  });
});

describe("what the page sends", () => {
  const line = { lessonId: "l1", stepId: "s1", part: "say" };
  it("keeps one of ours, leaves a missing one out, and turns anything else into the default", () => {
    expect(speechRequestSchema.parse({ ...line, voice: "selene" }).voice).toBe("selene");
    expect(speechRequestSchema.parse(line).voice).toBeUndefined();
    for (const voice of ["aura-2-zeus-en", "zeus", 7, null]) expect(speechRequestSchema.parse({ ...line, voice }).voice).toBe("hermes");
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
    expect(kept({ play: false, voice: "arcas" }).voice).toBe("hermes");
    expect(kept({ play: false }).voice).toBe("hermes");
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
    expect((await speak("This one is Iris.", "en", "iris")).voice).toBe("aura-2-iris-en");
    expect((await speak("This one is the default.", "en")).voice).toBe("aura-2-hermes-en");
    expect((await speak("Это Полина.", "ru", "iris")).voice).toBe("flux-polina-ru");
    const speaks = asked.filter((u) => u.includes("/speak"));
    expect(speaks.map(voiceIn)).toEqual(["aura-2-iris-en", "aura-2-hermes-en", "flux-polina-ru"]);
    expect(speaks[2]).toContain("/v2/speak");
  });

  it("never speaks in a voice that isn't ours, even when the caller's types are bypassed", async () => {
    const asked = deepgram();
    const spoken = await speak("Someone asked for Zeus.", "en", "aura-2-zeus-en" as never);
    expect(spoken.voice).toBe("aura-2-hermes-en");
    expect(asked.filter((u) => u.includes("/speak")).map(voiceIn)).toEqual(["aura-2-hermes-en"]);
  });

  it("keeps each voice's recording apart: the same words in another voice are recorded again", async () => {
    const asked = deepgram();
    await speak("The same words twice.", "en", "aries");
    await speak("The same words twice.", "en", "aries");
    await speak("The same words twice.", "en", "selene");
    expect(asked.filter((u) => u.includes("/speak")).map(voiceIn)).toEqual(["aura-2-aries-en", "aura-2-selene-en"]);
  });
});
