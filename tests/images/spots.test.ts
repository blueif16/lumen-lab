// Spots, comparisons and what a picture offers him (lib/images/schema.ts), and the look that finds the places (places.ts) with a
// model that stands in for the real one.
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { HALVES, PICTURES } from "@/app/dev/images/look/pictures";
import { CAN_SET, COMPARE_MD, IMAGE_GUIDE_MD, SPOTS_MD } from "@/lib/images/guide";
import { boxOf, placeSpots, withPlaces, type See } from "@/lib/images/places";
import { checkImageData, imageWrittenSchema, isMade, needsImage, needsPlaces, pictureOffers, PLACES_ON, spotsOf, wayOf, type ImageData, type ImageMade } from "@/lib/images/schema";
import { checkWidget } from "@/lib/widgets";
import { offersOf } from "@/lib/widgets/offers";

const web = { source: "web", url: "https://a.example/street.jpg", alt: "A Roman street." };
const generated = { source: "generated", prompt: "A real photograph of a Roman street with stepping stones.", alt: "A Roman street.", aspect: "16:9" };
const spots = [{ name: "Stepping stones", says: "They let people cross.", look: "three flat stones" }, { name: "Ruts", says: "Carts wore them into the stone." }];
const at = { x: 0.2, y: 0.5, w: 0.2, h: 0.1 };
const read = (data: unknown): ImageData => { const r = checkImageData(data); if (!r.ok) throw new Error(r.issues.join("; ")); return r.data; };
const issues = (data: unknown) => { const r = checkImageData(data); return r.ok ? [] : r.issues; };

describe("what he writes", () => {
  it("passes for every picture of the dev page, and none of the old ones changed", () => {
    for (const spec of [...Object.values(PICTURES), HALVES]) expect(checkWidget(spec), spec.title).toMatchObject({ ok: true });
    expect(read(web)).toEqual(web);
    expect(read(generated)).toEqual(generated);
  });
  it("takes spots, a question and a comparison in both sources", () => {
    expect(issues({ ...web, spots, find: "How did people cross?" })).toEqual([]);
    expect(issues({ ...generated, spots })).toEqual([]);
    expect(issues({ ...generated, compare: { names: ["Then", "Now"] } })).toEqual([]);
    expect(issues({ ...web, compare: { names: ["Then", "Now"], url: "https://a.example/now.jpg" } })).toEqual([]);
  });
  it("says what to change", () => {
    expect(issues({ ...web, find: "What do you see?" })[0]).toMatch(/find needs spots/);
    expect(issues({ ...web, spots: [spots[0], { ...spots[1], name: "stepping stones" }] })[0]).toMatch(/same name/);
    expect(issues({ ...web, spots, compare: { names: ["A", "B"], url: "https://a.example/b.jpg" } })[0]).toMatch(/not both/);
    expect(issues({ ...web, compare: { names: ["Then", "Now"] } })[0]).toMatch(/compare\.url/);
    expect(issues({ source: "web", query: "Roman street", alt: "A street.", compare: { names: ["Then", "Now"], url: "https://a.example/b.jpg" } })[0]).toMatch(/A search can't find two/);
    expect(issues({ ...generated, compare: { names: ["Then", "Now"], url: "https://a.example/b.jpg" } })[0]).toMatch(/Leave url out/);
  });
});

describe("places", () => {
  it("count only in the picture they were seen in", () => {
    const placed = [{ ...spots[0], at }, spots[1]];
    // Made up: nobody looked.
    expect(spotsOf(read({ ...web, spots: placed })).some((s) => s.at)).toBe(false);
    expect(spotsOf(read({ ...web, spots: placed, seen: { of: web.url } }))[0].at).toEqual(at);
    // Carried over to another picture.
    const moved = read({ ...web, url: "https://a.example/other.jpg", spots: placed, seen: { of: web.url } });
    expect(spotsOf(moved).some((s) => s.at)).toBe(false);
    expect(moved.seen).toBeUndefined();
  });
  it("keep the other ones of the same kind, but never without the first", () => {
    const also = [{ x: 0.6, y: 0.5, w: 0.1, h: 0.1 }];
    expect(spotsOf(read({ ...web, spots: [{ ...spots[0], at, also }], seen: { of: web.url } }))[0].also).toEqual(also);
    expect(spotsOf(read({ ...web, spots: [{ ...spots[0], also }], seen: { of: web.url } }))[0].also).toBeUndefined();
    expect(spotsOf(read({ ...web, spots: [{ ...spots[0], at, also }] }))[0].also).toBeUndefined();
  });
  it("a picture made again is written again with its old places left behind", () => {
    const kept = { ...generated, asset: "img_abcdefghjk12", width: 1536, height: 864, spots: [{ ...spots[0], at }], seen: { of: "img_abcdefghjk12" } };
    expect(isMade(kept)).toBe(true);
    const { asset, width, height, ...written } = kept;
    void [asset, width, height];
    expect(imageWrittenSchema.safeParse(written).success).toBe(true);
    expect(spotsOf(read({ ...kept, asset: "img_000000000000" }))[0].at).toBeUndefined();
  });
  it("without any, a search becomes spots to go through", () => {
    expect(wayOf(read({ ...web, spots, find: "How did people cross?" }))).toBe("spots");
    expect(wayOf(read({ ...web, spots: [{ ...spots[0], at }], find: "How?", seen: { of: web.url } }))).toBe("find");
    expect(wayOf(read(web))).toBe("look");
  });
  it("aren't asked for while nobody can look", async () => {
    const made = read({ ...web, spots }) as ImageMade;
    expect(needsPlaces(made)).toBe(true);
    expect(needsImage({ kind: "image", data: made })).toBe(false);
    expect(await withPlaces(made)).toBe(made);
  });
});

describe("what he is told", () => {
  it("is how to compare, and nothing of spots while nobody could say where they are", () => {
    expect(IMAGE_GUIDE_MD).toContain('"compare": {"names": ["Healthy", "Ill"]}');
    expect(IMAGE_GUIDE_MD.includes(SPOTS_MD)).toBe(PLACES_ON);
    expect(/"spots"/.test(IMAGE_GUIDE_MD)).toBe(PLACES_ON);
  });
  it("speaks of setting the divider only when the server lets him", () => {
    expect(COMPARE_MD.includes("`set`")).toBe(CAN_SET);
    expect(CAN_SET).toBe("divider" in offersOf(PICTURES.years).settable);
  });
  it("shows examples that pass", () => {
    const spot = JSON.parse(SPOTS_MD.match(/`(\{"name".*?\})`/)![1]) as unknown;
    expect(issues({ ...web, spots: [spot], find: SPOTS_MD.match(/"find": "(.*?)"/)![1] })).toEqual([]);
  });
});

describe("what it offers him", () => {
  it("is what one can do with this picture", () => {
    expect(pictureOffers(read(web))).toMatchObject({ state: ["view"], settable: {}, actions: [], marks: [] });
    expect(pictureOffers(read({ ...web, spots }))).toMatchObject({ settable: { spot: { min: 0, max: 2 } }, actions: ["next"], marks: ["done"] });
    expect(pictureOffers(read(PICTURES.find.data))).toMatchObject({ actions: ["show"], marks: ["done", "stuck"] });
    // Which spots have no mark, so that he says "look here" only about those that do.
    expect(pictureOffers(read({ ...web, spots })).state).toContain("unmarked");
    expect(pictureOffers(read(PICTURES.find.data)).state).not.toContain("unmarked");
    expect(pictureOffers(read(PICTURES.years.data))).toMatchObject({ settable: { divider: { min: 0, max: 100 } }, units: { divider: "%" } });
  });
});

describe("the look at the finished picture", () => {
  const picture = () => sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#888" } }).png().toBuffer();
  const made = read({ ...web, spots: [...spots, { name: "A dog", says: "It sleeps.", look: "a sleeping dog" }] }) as ImageMade;
  /** Answers the first look with `boxes`, and the second with the number of the spot it sees in each cut-out. */
  const model = (boxes: (number[] | null)[], cuts: (number | null)[]) => {
    const asked: string[] = [];
    const see: See = async ({ name, user, picture }) => {
      asked.push(name);
      expect(picture).toMatch(/^data:image\/jpeg;base64,/);
      if (name === "find") {
        expect(user).toContain("1. Stepping stones: three flat stones");
        return { spots: boxes.map((box, i) => ({ n: i + 1, there: !!box, box })) };
      }
      return { cuts: cuts.map((spot, i) => ({ n: i + 1, shows: "something", spot })) };
    };
    return { see, asked };
  };

  it("keeps a place only when the cut-out shows the spot again", async () => {
    const { see, asked } = model([[200, 500, 400, 600], [500, 700, 650, 800], null], [1, null]);
    const out = await placeSpots(made, { bytes: picture, see });
    expect(asked).toEqual(["find", "check"]);
    expect(out.seen).toEqual({ of: web.url });
    expect(out.spots!.map((s) => s.at)).toEqual([{ x: 0.2, y: 0.5, w: 0.2, h: 0.1 }, undefined, undefined]);
    expect(isMade(out)).toBe(true);
    expect(needsPlaces(out)).toBe(false);
  });
  it("keeps every other one of the same kind that the second look recognises", async () => {
    const one = model([], [1, null, 1, 2]).see;
    const see: See = async (o) => (o.name === "check" ? one(o) : { spots: [
      { n: 1, there: true, box: [200, 500, 400, 600], more: [[500, 500, 600, 600], [700, 500, 800, 600]] },
      { n: 2, there: true, box: [500, 700, 650, 800] },
      { n: 3, there: false, box: null, more: null },
    ] });
    const out = await placeSpots(made, { bytes: picture, see });
    expect(out.spots![0]).toMatchObject({ at, also: [{ x: 0.7, y: 0.5, w: 0.1, h: 0.1 }] });
    expect(out.spots![1].at).toBeDefined();
    expect(out.spots![1].also).toBeUndefined();
    expect(out.spots![2].at).toBeUndefined();
    expect(isMade(out)).toBe(true);
  });
  it("cuts out no more at a time than can be told apart", async () => {
    const many = read({ ...web, spots: Array.from({ length: 8 }, (_, i) => ({ name: `Print ${i}`, says: "A footprint." })) }) as ImageMade;
    const sheets: number[] = [];
    const see: See = async ({ name, user }) => {
      const row = (i: number) => [i * 100, 100, i * 100 + 80, 200];
      if (name === "find") return { spots: many.spots!.map((_, i) => ({ n: i + 1, there: true, box: row(i), more: [row(i + 1)] })) };
      const n = Number(user.match(/has (\d+) cut-outs/)![1]), from = sheets.reduce((a, b) => a + b, 0);
      sheets.push(n);
      return { cuts: Array.from({ length: n }, (_, i) => ({ n: i + 1, shows: "a print", spot: Math.floor((from + i) / 2) + 1 })) };
    };
    const out = await placeSpots(many, { bytes: picture, see });
    expect(sheets).toEqual([12, 4]);
    expect(out.spots!.every((s) => s.at && s.also?.length === 1)).toBe(true);
  });
  it("takes two boxes that got mixed up for what they are: wrong", async () => {
    const out = await placeSpots(made, { bytes: picture, see: model([[200, 500, 400, 600], [500, 700, 650, 800], null], [2, 1]).see });
    expect(out.spots!.every((s) => !s.at)).toBe(true);
    expect(out.seen).toBeDefined();
  });
  it("asks nothing more when nothing was seen, and gives the picture back when the look fails", async () => {
    const none = model([null, null, null], []);
    expect((await placeSpots(made, { bytes: picture, see: none.see })).seen).toEqual({ of: web.url });
    expect(none.asked).toEqual(["find"]);
    expect(await placeSpots(made, { bytes: picture, see: async () => { throw new Error("402"); } })).toBe(made);
    expect(await placeSpots(made, { bytes: async () => Buffer.from("not a picture"), see: none.see })).toBe(made);
  });
  it("refuses boxes that can't be right", () => {
    const size = { width: 1000, height: 500 };
    expect(boxOf([0, 0, 1000, 1000], size)).toBeNull();
    expect(boxOf([500, 500, 505, 900], size)).toBeNull();
    expect(boxOf([600, 200, 300, 400], size)).toBeNull();
    expect(boxOf([1, 2, 3], size)).toBeNull();
    expect(boxOf([900, 900, 1200, 1100], size)).toEqual({ x: 0.9, y: 0.9, w: 0.1, h: 0.1 });
  });
});
