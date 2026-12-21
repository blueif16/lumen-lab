// Web search and the web picture pick, with no network: what is sent to Exa, what comes back, and which picture is taken.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { altMatches, pickPicture, usable } from "@/lib/images/web";
import { webSearch, WebSearchError, type WebResult } from "@/lib/web/search";

beforeEach(() => { vi.stubEnv("EXA_API_KEY", "exa-test-key"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("webSearch", () => {
  it("asks Exa with the key in its header, for highlights and each page's pictures", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Response.json({ results: [{
        title: "Heart valves", url: "https://example.org/heart", image: "https://example.org/og.jpg", highlights: ["The heart has four valves."],
        extras: {
          richImageLinks: [{ url: "https://example.org/valves.jpg", alt: " Heart valves " }],
          imageLinks: ["https://example.org/valves.jpg", "https://example.org/other.png", "data:image/png;base64,xx"],
        },
      }, { title: null, url: "https://example.org/bare" }, { title: "Not a page", url: "javascript:alert(1)" }] });
    });
    const out = await webSearch("heart valves", { images: 8, results: 3 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.exa.ai/search");
    expect(new Headers(calls[0].init.headers).get("x-api-key")).toBe("exa-test-key");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      query: "heart valves", type: "auto", numResults: 3, contents: { highlights: true, extras: { imageLinks: 8, richImageLinks: 8 } },
    });
    expect(out).toEqual([
      {
        title: "Heart valves", url: "https://example.org/heart", image: "https://example.org/og.jpg", highlights: ["The heart has four valves."],
        images: [{ url: "https://example.org/valves.jpg", alt: "Heart valves" }, { url: "https://example.org/other.png", alt: "" }],
      },
      { title: "https://example.org/bare", url: "https://example.org/bare", image: null, images: [], highlights: [] },
    ]);
  });

  it("asks for no pictures unless told to", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => { body = JSON.parse(String(init.body)); return Response.json({ results: [] }); });
    await webSearch("x y");
    expect(body.contents).toEqual({ highlights: true });
  });

  it("says so when it has no key, and when Exa refuses, without the key", async () => {
    vi.stubEnv("EXA_API_KEY", "");
    await expect(webSearch("a")).rejects.toMatchObject({ code: "config" });
    vi.stubEnv("EXA_API_KEY", "exa-test-key");
    vi.stubGlobal("fetch", async () => new Response("Invalid API key", { status: 401 }));
    const e = await webSearch("a").catch((x) => x);
    expect(e).toBeInstanceOf(WebSearchError);
    expect(e.message).toBe("Web search answered 401: Invalid API key");
    vi.stubGlobal("fetch", async () => { throw Object.assign(new Error("x"), { name: "TimeoutError" }); });
    await expect(webSearch("a")).rejects.toThrow(/timed out/);
  });
});

const page = (url: string, image: string | null, images: { url: string; alt: string }[] = [], title = "A page"): WebResult =>
  ({ title, url, image, images, highlights: [] });

describe("the pick", () => {
  it("takes a picture whose alt says what was searched for, before any page's own picture", () => {
    const pick = pickPicture("heart valves diagram", [
      page("https://a.example/1", "https://a.example/hero.jpg", [{ url: "https://a.example/diet-ad.jpg", alt: "What is your weight-loss goal?" }]),
      page("https://b.example/2", "https://b.example/og.jpg", [{ url: "https://b.example/9380.jpg", alt: "Heart valves" }]),
    ]);
    expect(pick).toMatchObject({ url: "https://b.example/9380.jpg", link: "https://b.example/2" });
  });

  it("matches a word in another form", () => {
    expect(altMatches("mitochondria electron micrograph", "Mitochondrion, TEM")).toBe(false);
    expect(altMatches("mitochondria micrograph", "Mitochondrion in a cell")).toBe(true);
    expect(altMatches("robot arm gripper", "Robotic grippers on a line")).toBe(true);
    expect(altMatches("heart valves", "The valve of a heart")).toBe(true);
    expect(altMatches("the of", "the of")).toBe(false);
  });

  it("uses the file name when the page gives no alt", () => {
    const pick = pickPicture("robot gripper", [page("https://a.example/1", null, [{ url: "https://cdn.a.example/x/robot-gripper-2f.jpg", alt: "" }])]);
    expect(pick?.why).toMatch(/file name/);
  });

  it("falls back to the first page's own picture", () => {
    const pick = pickPicture("Pompeii street", [
      page("https://a.example/1", null, [{ url: "https://a.example/map.jpg", alt: "A map of Italy" }]),
      page("https://b.example/2", "https://b.example/via-dell-abbondanza.jpg", [], "Via dell'Abbondanza"),
    ]);
    expect(pick).toMatchObject({ url: "https://b.example/via-dell-abbondanza.jpg", link: "https://b.example/2" });
  });

  it("never takes icons, logos, share cards, small thumbnails or plain http", () => {
    for (const url of [
      "https://x.example/static/logo.png", "https://x.example/favicon.ico", "https://x.example/a/diagram.svg", "https://x.example/img/icons/heart.png",
      "https://www.mayoclinic.org/images/socialmedia-metadata/mc_opengraph_600x315.jpg", "https://medlineplus.gov/images/share_ency_3.jpg",
      "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Heart.jpg/120px-Heart.jpg", "https://x.example/wp-content/heart-150x150.jpg",
      "https://x.example/tmcd_3btn_130x235_v7.gif", "https://x.example/heart.jpg?w=100", "http://x.example/heart.jpg", "not a url",
    ]) expect(usable(url), url).toBe(false);
    for (const url of [
      "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Heart.jpg/1280px-Heart.jpg", "https://x.example/heart-1024x768.jpg",
      "https://a.storyblok.com/f/169662/1540x866/5e9ecd42a4/tomesens-45.jpg/m/735x413", "https://openvla.github.io/static/images/openvla_model.jpg",
    ]) expect(usable(url), url).toBe(true);
  });

  it("is nothing when nothing is usable", () => {
    expect(pickPicture("heart", [page("https://a.example/1", "https://a.example/logo.png")])).toBeNull();
  });
});
