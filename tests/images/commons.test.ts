// Web pictures from Commons, with no network: which licences are kept, the credit, the pick, and that only Commons is fetched.
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findOnCommons, judge, openLicence, plainText, SearchError, type CommonsPage } from "@/lib/images/commons";
import { imageDeps } from "@/lib/images/service";

const realDeps = { ...imageDeps };
beforeEach(() => { imageDeps.sleep = async () => {}; });
afterEach(() => { Object.assign(imageDeps, realDeps); });

const page = (n: number, file: string, licence: { code: string; short: string }, extra: Partial<NonNullable<CommonsPage["imageinfo"]>[0]> = {}): CommonsPage => ({
  title: `File:${file}`, index: n,
  imageinfo: [{
    url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${encodeURIComponent(file)}`,
    thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${encodeURIComponent(file)}/1600px-x.jpg`,
    descriptionurl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`,
    mime: "image/jpeg", width: 1600, height: 1200,
    extmetadata: {
      License: { value: licence.code }, LicenseShortName: { value: licence.short },
      LicenseUrl: { value: licence.code.startsWith("cc-by") ? "http://creativecommons.org/licenses/by-sa/4.0" : "" },
      Artist: { value: '<bdi><a href="https://www.wikidata.org/wiki/Q1"><span title="French photographer">Henri Manuel</span></a></bdi>' },
      ImageDescription: { value: "" },
    },
    ...extra,
  }],
});
const PD = { code: "pd", short: "Public domain" };
const BYSA = { code: "cc-by-sa-4.0", short: "CC BY-SA 4.0" };

describe("licences", () => {
  it("keeps public domain, CC0, CC BY and CC BY-SA, by Commons' code", () => {
    for (const code of ["pd", "cc0", "cc-by-4.0", "cc-by-2.0", "cc-by-sa-3.0", "cc-by-sa-3.0-de", "CC-BY-SA-4.0"]) expect(openLicence(code, ""), code).toBe(true);
  });

  it("drops everything else", () => {
    for (const code of ["gfdl", "fal", "cc-by-nc-4.0", "cc-by-nd-4.0", "cc-by-nc-sa-2.0", "attribution", "copyrighted free use"]) expect(openLicence(code, ""), code).toBe(false);
  });

  it("falls back to the short name only when there is no code", () => {
    expect(openLicence("", "Public domain")).toBe(true);
    expect(openLicence("", "CC BY-SA 4.0")).toBe(true);
    expect(openLicence("", "No restrictions")).toBe(false);
    expect(openLicence("gfdl", "Public domain")).toBe(false);
  });
});

describe("the credit", () => {
  it("is the author's name without the markup or what Commons hides", () => {
    expect(plainText('<bdi><a href="x"><span title="French photographer">Henri Manuel</span></a></bdi>')).toBe("Henri Manuel");
    expect(plainText('Unknown author<span style="display: none;">Unknown author</span>')).toBe("Unknown author");
    expect(plainText("Ann &amp; Bob &#8211; Lab")).toBe("Ann & Bob – Lab");
    expect(plainText("a".repeat(300), 20)).toHaveLength(20);
  });

  it("keeps author, licence, its link and the page", () => {
    const [best] = judge("Marie Curie", [page(1, "Marie Curie 1903.jpg", BYSA)]);
    expect(best.credit).toEqual({
      author: "Henri Manuel", licence: "CC BY-SA 4.0", licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0",
      page: "https://commons.wikimedia.org/wiki/File:Marie%20Curie%201903.jpg", file: "Marie Curie 1903.jpg",
    });
  });

  it("says Unknown author when there is none", () => {
    const p = page(1, "A.jpg", PD);
    p.imageinfo![0].extmetadata!.Artist = { value: "" };
    expect(judge("a", [p])[0].credit?.author).toBe("Unknown author");
  });
});

describe("judging what a search returned", () => {
  it("drops closed licences, non-pictures, small and thin ones, and says why", () => {
    const out = judge("Hubble", [
      page(1, "Hubble NC.jpg", { code: "cc-by-nc-2.0", short: "CC BY-NC 2.0" }),
      page(2, "Hubble.webm", PD, { mime: "video/webm" }),
      page(3, "Hubble.pdf", PD, { mime: "application/pdf" }),
      page(4, "Hubble tiny.jpg", PD, { width: 350, height: 250 }),
      page(5, "Hubble banner.jpg", PD, { width: 3000, height: 400 }),
      page(6, "Hubble.gif", PD, { mime: "image/gif" }),
      page(7, "Hubble ok.jpg", PD),
    ]);
    const why = Object.fromEntries(out.map((c) => [c.file, c.kept ? "kept" : c.why]));
    expect(why).toEqual({
      "Hubble NC.jpg": "licence not open enough (CC BY-NC 2.0)",
      "Hubble.webm": "not a picture (video/webm)",
      "Hubble.pdf": "not a picture (application/pdf)",
      "Hubble tiny.jpg": "too small (350×250)",
      "Hubble banner.jpg": "too long and thin (3000×400)",
      "Hubble.gif": "not a picture (image/gif)",
      "Hubble ok.jpg": "kept",
    });
    expect(out[0].file).toBe("Hubble ok.jpg");
  });

  it("picks the file whose name says what was asked for, over Commons' first result", () => {
    const out = judge("Marie Curie portrait", [page(1, "Solvay conference 1927.jpg", PD), page(2, "Marie Curie, portrait, 1900.jpg", PD)]);
    expect(out[0].file).toBe("Marie Curie, portrait, 1900.jpg");
  });

  it("doesn't count filler words as a match", () => {
    const out = judge("telescope in orbit", [page(1, "Station in the sky.jpg", PD), page(2, "Telescope (1990).jpg", PD)]);
    expect(out[0].file).toBe("Telescope (1990).jpg");
  });

  it("drops a page that isn't on Commons", () => {
    expect(judge("x", [page(1, "X.jpg", PD, { descriptionurl: "https://example.com/File:X.jpg" })])[0].kept).toBe(false);
  });
});

describe("findOnCommons", () => {
  const picture = () => sharp({ create: { width: 64, height: 48, channels: 3, background: "#777" } }).jpeg().toBuffer();
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("tries a busy search again, then downloads the best picture", async () => {
    const asked: string[] = [];
    let searches = 0;
    const bytes = await picture();
    imageDeps.fetch = async (url) => {
      asked.push(new URL(url).hostname);
      if (url.startsWith("https://commons.wikimedia.org/w/api.php")) {
        return ++searches < 3 ? json({ error: { code: "cirrussearch-too-busy-error" } }) : json({ query: { pages: [page(1, "Marie Curie 1903.jpg", PD)] } });
      }
      return new Response(new Uint8Array(bytes), { headers: { "content-type": "image/jpeg" } });
    };
    const found = await findOnCommons("Marie Curie");
    expect(searches).toBe(3);
    expect(found.credit.file).toBe("Marie Curie 1903.jpg");
    expect(found.bytes.equals(bytes)).toBe(true);
    expect(new Set(asked)).toEqual(new Set(["commons.wikimedia.org", "upload.wikimedia.org"]));
  });

  it("reports an API error as an error, never as nothing found", async () => {
    imageDeps.fetch = async () => json({ error: { code: "badvalue" } });
    await expect(findOnCommons("x y")).rejects.toThrow(/search failed: badvalue/);
  });

  it("says no match, with what it saw, when nothing is open enough", async () => {
    imageDeps.fetch = async () => json({ query: { pages: [page(1, "A.jpg", { code: "gfdl", short: "GFDL" })] } });
    const e = await findOnCommons("a b").catch((x) => x);
    expect(e).toBeInstanceOf(SearchError);
    expect(e.code).toBe("no_match");
    expect(e.candidates[0].why).toMatch(/licence/);
  });

  it("never fetches a picture from outside Wikimedia's hosts", async () => {
    const asked: string[] = [];
    imageDeps.fetch = async (url) => {
      asked.push(url);
      return json({ query: { pages: [page(1, "A.jpg", PD, { thumburl: "https://evil.example/a.jpg" })] } });
    };
    await expect(findOnCommons("a b")).rejects.toThrow(/couldn't be downloaded/);
    expect(asked.some((u) => u.includes("evil.example"))).toBe(false);
  });

  it("doesn't follow a redirect away from Commons", async () => {
    const asked: string[] = [];
    imageDeps.fetch = async (url) => {
      asked.push(url);
      if (url.startsWith("https://commons.wikimedia.org/")) return json({ query: { pages: [page(1, "A.jpg", PD)] } });
      return new Response(null, { status: 302, headers: { location: "https://evil.example/a.jpg" } });
    };
    await expect(findOnCommons("a b")).rejects.toThrow(/couldn't be downloaded/);
    expect(asked.some((u) => u.includes("evil.example"))).toBe(false);
  });
});
