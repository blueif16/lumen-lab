// Our side of Deepgram: the pass the browser listens with, and how many each person gets. Deepgram is a pretend one.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listenUrl, takePass, voicePass } from "../../lib/voice";

let asked: { url: string; init: RequestInit }[];
let answer: () => Response;

beforeEach(() => {
  asked = [];
  answer = () => Response.json({ access_token: "jwt", expires_in: 30 });
  vi.stubEnv("DEEPGRAM_API_KEY", "key");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    asked.push({ url, init });
    return answer();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("a pass is asked for with our key, for 30 seconds, and comes with where to listen", async () => {
  const terms = Array.from({ length: 70 }, (_, i) => `term ${i}`);
  const pass = await voicePass(terms);
  expect(asked.map(({ url, init }) => [url, init.method, (init.headers as Record<string, string>).Authorization, JSON.parse(String(init.body))]))
    .toEqual([["https://api.deepgram.com/v1/auth/grant", "POST", "Token key", { ttl_seconds: 30 }]]);
  expect([pass.token, pass.expiresIn, pass.url]).toEqual(["jwt", 30, listenUrl(terms)]);
  const url = new URL(pass.url);
  expect([url.origin, url.pathname]).toEqual(["wss://api.deepgram.com", "/v2/listen"]);
  expect(Object.fromEntries([...url.searchParams].filter(([k]) => k !== "keyterm"))).toEqual({
    model: "flux-general-multi", encoding: "linear16", sample_rate: "16000", eager_eot_threshold: "0.5", eot_threshold: "0.7", eot_timeout_ms: "1500",
  });
  expect(url.searchParams.getAll("keyterm")).toEqual(terms.slice(0, 60));
});

it("a key that can't make passes says what it needs", async () => {
  answer = () => Response.json({ err_code: "FORBIDDEN", err_msg: "Insufficient permissions." }, { status: 403 });
  await expect(voicePass([])).rejects.toThrow(/Member role/);
  vi.stubEnv("DEEPGRAM_API_KEY", "");
  await expect(voicePass([])).rejects.toThrow(/not set/);
});

it("twenty passes a minute for each person", () => {
  const at = 1_000_000;
  const took = Array.from({ length: 21 }, (_, i) => takePass("p1", at + i));
  expect([took.filter(Boolean).length, took.at(-1)]).toEqual([20, false]);
  expect(takePass("p2", at)).toBe(true);
  expect(takePass("p1", at + 60_001)).toBe(true);
});
