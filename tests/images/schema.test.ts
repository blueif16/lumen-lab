// The image widget's data, as he writes it and as it is once made: the exact limits, and the reasons he is told.
import { describe, expect, it } from "vitest";
import { checkImageData, imageMadeSchema, imageWrittenSchema, isMade, LIMITS } from "@/lib/images/schema";

const generated = { source: "generated", prompt: "A real photograph of a red mangrove's prop roots at low tide.", alt: "Mangrove roots in shallow water.", aspect: "16:9" };
const web = { source: "web", query: "Marie Curie portrait", alt: "A photograph of Marie Curie." };
const byAddress = { source: "web", url: "https://upload.wikimedia.org/wikipedia/commons/3/3f/HST-SM4.jpeg", link: "https://en.wikipedia.org/wiki/Hubble_Space_Telescope", alt: "Hubble above the Earth." };

describe("as he writes it", () => {
  it("takes both sources", () => {
    expect(imageWrittenSchema.safeParse(generated).success).toBe(true);
    expect(imageWrittenSchema.safeParse(web).success).toBe(true);
    expect(imageWrittenSchema.safeParse({ ...web, caption: "Marie Curie in 1900." }).success).toBe(true);
  });

  it("holds the prompt to its exact limits", () => {
    const ok = (n: number) => imageWrittenSchema.safeParse({ ...generated, prompt: "x".repeat(n) }).success;
    expect([ok(LIMITS.prompt.min - 1), ok(LIMITS.prompt.min), ok(LIMITS.prompt.max), ok(LIMITS.prompt.max + 1)]).toEqual([false, true, true, false]);
  });

  it("holds the search, alt and caption to theirs", () => {
    const q = (n: number) => imageWrittenSchema.safeParse({ ...web, query: "q".repeat(n) }).success;
    expect([q(LIMITS.query.min - 1), q(LIMITS.query.min), q(LIMITS.query.max), q(LIMITS.query.max + 1)]).toEqual([false, true, true, false]);
    expect(imageWrittenSchema.safeParse({ ...web, alt: "ab" }).success).toBe(false);
    expect(imageWrittenSchema.safeParse({ ...web, alt: "a".repeat(LIMITS.alt.max + 1) }).success).toBe(false);
    expect(imageWrittenSchema.safeParse({ ...web, caption: "c".repeat(LIMITS.caption.max) }).success).toBe(true);
    expect(imageWrittenSchema.safeParse({ ...web, caption: "c".repeat(LIMITS.caption.max + 1) }).success).toBe(false);
  });

  it("only knows our shapes", () => {
    for (const aspect of ["16:9", "3:2", "1:1", "3:4"]) expect(imageWrittenSchema.safeParse({ ...generated, aspect }).success).toBe(true);
    expect(imageWrittenSchema.safeParse({ ...generated, aspect: "21:9" }).success).toBe(false);
    expect(imageWrittenSchema.safeParse({ ...generated, aspect: undefined }).success).toBe(false);
  });

  it("takes a web picture by its address or by a search, never a link as the search", () => {
    for (const query of ["https://example.com/a.jpg", "see www.example.com", "ftp://x/y.png"]) {
      expect(imageWrittenSchema.safeParse({ ...web, query }).success).toBe(false);
    }
    expect(imageWrittenSchema.safeParse(byAddress).success).toBe(true);
    expect(imageWrittenSchema.safeParse({ ...web, url: "https://example.com/a.jpg" }).success).toBe(true);
    const neither = checkImageData({ source: "web", alt: "A picture." });
    expect(neither.ok).toBe(false);
    if (!neither.ok) expect(neither.issues).toEqual(["data.url: A url, or a query to search for one."]);
  });

  it("takes only http(s) addresses", () => {
    for (const url of ["javascript:alert(1)", "data:image/png;base64,AAAA", "file:///etc/passwd", "ftp://x.example/a.jpg", "not a url"]) {
      expect(imageWrittenSchema.safeParse({ ...byAddress, url }).success, url).toBe(false);
    }
    expect(imageWrittenSchema.safeParse({ ...byAddress, link: "javascript:alert(1)" }).success).toBe(false);
  });

  it("can't carry an asset of his own making", () => {
    expect(imageWrittenSchema.safeParse({ ...generated, asset: "img_000000000000" }).success).toBe(false);
  });
});

describe("once made", () => {
  const made = { asset: "img_abcdefghjk12", width: 1536, height: 864 };

  it("has its asset and size; a web picture has its address", () => {
    expect(imageMadeSchema.safeParse({ ...generated, ...made }).success).toBe(true);
    expect(isMade({ ...generated, ...made })).toBe(true);
    expect(isMade(generated)).toBe(false);
    expect(isMade(byAddress)).toBe(true);
    expect(isMade({ ...web, url: "https://a.example/x.jpg" })).toBe(true);
    expect(isMade(web)).toBe(false);
  });

  it("takes only our own ids", () => {
    expect(imageMadeSchema.safeParse({ ...generated, ...made, asset: "../../etc/passwd" }).success).toBe(false);
    expect(imageMadeSchema.safeParse({ ...generated, ...made, asset: "img_ABC" }).success).toBe(false);
  });

  it("a web picture carries no asset", () => {
    expect(imageMadeSchema.safeParse({ ...byAddress, ...made }).success).toBe(false);
  });
});

describe("checkImageData, for checkWidget", () => {
  it("passes both forms", () => {
    expect(checkImageData(generated).ok).toBe(true);
    expect(checkImageData(byAddress).ok).toBe(true);
    expect(checkImageData(web).ok).toBe(true);
  });

  it("says what is wrong in the branch he chose", () => {
    const r = checkImageData({ ...generated, aspect: "2:1" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.join(" ")).toMatch(/data\.aspect/);
    const s = checkImageData({ source: "camera" });
    expect(s.ok).toBe(false);
    if (!s.ok) expect(s.issues).toEqual(['data.source: "generated" or "web"']);
  });
});
