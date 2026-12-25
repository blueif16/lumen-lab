// Where a picture's spots are (docs/design/picture.md, "Places"). He names what there is to see and what it looks like; he has
// never seen the picture, so he can't say where it is. This looks at the finished picture, a generated or a found one, and
// answers that, in two looks:
//   1. the whole picture: a box around each spot that is there, or none, and around every other one like it: whoever searches
//      for footprints and taps the second one is right too;
//   2. the boxes alone, cut out and numbered, without being told what the first look said: what each shows. Only a box whose
//      cut-out shows its spot counts.
// A spot that isn't in the picture, or that the second look doesn't recognise, stays without a place: it is then told without a
// mark. A wrong mark would teach something false; a missing one doesn't.
//
// Off until a model can look again (PLACES_ON in ./schema.ts): nothing calls it yet. To turn it on, call `withPlaces` on what
// resolveImage returns in lib/images/job.ts and set PLACES_ON; tests/images/try-places.ts says how well it finds things.
// Server only.
import sharp from "sharp";
import { z } from "zod";
import { callModel } from "../fireworks";
import { storage } from "../storage";
import { boxSchema, LIMITS, needsPlaces, pictureKey, PLACES_ON, spotsOf, type Box, type ImageMade, type Spot } from "./schema";
import { imageKey } from "./store";

/** The picture as the model gets it: the longest side it is still sharp at, and small enough to send. */
const SIDE = 1280;
const MAX_BYTES = 25 * 1024 * 1024;
const FETCH_MS = 8_000;
/** One cut-out in the second look, and how much of what is around the box it shows, as a part of the box. */
const CELL = 360;
const AROUND = 0.35;
/** Cut-outs on one sheet: more are too small in it to be told apart. */
const SHEET = 12;
/** A box over most of the picture says nothing about where. One under this many pixels can't be recognised. */
const MOST = 0.75;
const LEAST_PX = 10;

/** Asks a model about a picture and gives back its JSON. */
export type See = (o: { name: string; system: string; user: string; picture: string; schema: z.ZodType }) => Promise<unknown>;
export interface PlaceDeps { bytes: (made: ImageMade) => Promise<Buffer>; see: See }

const SYSTEM = `You look at a picture and say only what is really in it. You answer in JSON.`;

const foundSchema = z.object({ spots: z.array(z.object({ n: z.number().int(), there: z.boolean(), box: z.array(z.number()).nullable(), more: z.array(z.array(z.number())).nullish() })) });
const shownSchema = z.object({ cuts: z.array(z.object({ n: z.number().int(), shows: z.string(), spot: z.number().int().nullable() })) });

const listed = (spots: Spot[]) => spots.map((s, i) => `${i + 1}. ${s.name}${s.look ? `: ${s.look}` : ""}`).join("\n");

export const findUser = (alt: string, spots: Spot[]) => `The picture is meant to show: ${alt}

Find each of these in it:
${listed(spots)}

For each number give "there": whether you can see it, and "box": [left, top, right, bottom] tightly around it, in thousandths of the picture's width and height, from its top left corner. If there are several of the same, "box" is the clearest one and "more" a box for each of the others, up to ${LIMITS.spots.also}. If you can't see it, "there" is false and "box" is null. Never guess a place.`;

export const checkUser = (spots: Spot[], cuts: number) => `This sheet has ${cuts} cut-outs from one picture, each with its number in the corner.

For each cut-out say in "shows", in a few words, what is in the middle of it. Then give "spot": the number of the one thing in this list that it shows, or null if it shows none of them.
${listed(spots)}`;

/** The model's box as fractions of the picture, or null for one that can't be right. */
export function boxOf(raw: number[] | null, size: { width: number; height: number }): Box | null {
  if (!raw || raw.length !== 4 || !raw.every(Number.isFinite)) return null;
  const [l, t, r, b] = raw.map((v) => Math.min(1000, Math.max(0, v)) / 1000);
  const box = { x: round(l), y: round(t), w: round(r - l), h: round(b - t) };
  if (box.w * size.width < LEAST_PX || box.h * size.height < LEAST_PX || box.w * box.h > MOST) return null;
  return boxSchema.safeParse(box).success ? box : null;
}
const round = (v: number) => Math.round(v * 1000) / 1000;

const dataUrl = (jpeg: Buffer) => `data:image/jpeg;base64,${jpeg.toString("base64")}`;

/** The boxes cut out of the picture, on one sheet, numbered from 1. */
async function sheet(picture: Buffer, size: { width: number; height: number }, boxes: Box[]): Promise<Buffer> {
  const cols = Math.ceil(Math.sqrt(boxes.length));
  const rows = Math.ceil(boxes.length / cols);
  const cells = await Promise.all(boxes.map(async (b, i) => {
    const pad = AROUND * Math.max(b.w * size.width, b.h * size.height);
    const left = Math.max(0, Math.floor(b.x * size.width - pad));
    const top = Math.max(0, Math.floor(b.y * size.height - pad));
    const width = Math.min(size.width - left, Math.ceil(b.w * size.width + 2 * pad));
    const height = Math.min(size.height - top, Math.ceil(b.h * size.height + 2 * pad));
    const cut = await sharp(picture).extract({ left, top, width, height }).resize(CELL, CELL, { fit: "contain", background: "#ffffff" }).toBuffer();
    const label = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><rect width="44" height="44" fill="#000"/><text x="22" y="32" font-family="sans-serif" font-size="30" font-weight="700" fill="#fff" text-anchor="middle">${i + 1}</text></svg>`);
    const at = { left: (i % cols) * (CELL + 12), top: Math.floor(i / cols) * (CELL + 12) };
    return [{ input: cut, ...at }, { input: label, ...at }];
  }));
  return sharp({ create: { width: cols * (CELL + 12), height: rows * (CELL + 12), channels: 3, background: "#808080" } })
    .composite(cells.flat()).jpeg({ quality: 86 }).toBuffer();
}

/**
 * The picture with its spots' places. A picture without spots, or one already looked at, comes back as it is. When the look
 * itself fails (no picture, no model) it comes back as it was, so a look never costs anyone the picture; it can be tried again.
 */
export async function placeSpots(made: ImageMade, deps: PlaceDeps = placeDeps): Promise<ImageMade> {
  const of = pictureKey(made);
  if (!needsPlaces(made) || !of) return made;
  // A generated comparison is two halves; it has no spots (schema.ts), so every picture here is one picture.
  const spots = spotsOf(made);
  try {
    const { data, info } = await sharp(await deps.bytes(made), { limitInputPixels: 80_000_000 }).rotate().flatten({ background: "#ffffff" })
      .resize({ width: SIDE, height: SIDE, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
    const first = foundSchema.parse(await deps.see({ name: "find", system: SYSTEM, user: findUser(made.alt, spots), picture: dataUrl(data), schema: foundSchema }));
    const cuts = spots.flatMap((_, spot) => {
      const f = first.spots.find((s) => s.n === spot + 1);
      const box = f?.there ? boxOf(f.box, info) : null;
      const more = (f?.more ?? []).slice(0, LIMITS.spots.also).flatMap((m) => boxOf(m, info) ?? []);
      return box ? [box, ...more].map((b) => ({ box: b, spot })) : [];
    });
    const right: Box[][] = spots.map(() => []);
    for (let from = 0; from < cuts.length; from += SHEET) {
      const some = cuts.slice(from, from + SHEET);
      const second = shownSchema.parse(await deps.see({
        name: "check", system: SYSTEM, user: checkUser(spots, some.length), picture: dataUrl(await sheet(data, info, some.map((c) => c.box))), schema: shownSchema,
      }));
      some.forEach((c, i) => { if (second.cuts.find((s) => s.n === i + 1)?.spot === c.spot + 1) right[c.spot].push(c.box); });
    }
    console.info(`[images] places in ${of.slice(0, 80)}: ${new Set(cuts.map((c) => c.spot)).size} of ${spots.length} seen, ${right.filter((b) => b.length).length} recognised again`);
    return { ...made, seen: { of }, spots: spots.map((s, i) => { const [at, ...also] = right[i]; return at ? { ...s, at, ...(also.length ? { also } : {}) } : s; }) };
  } catch (e) {
    console.warn(`[images] places in ${of.slice(0, 80)}: not looked at (${(e as Error).message.slice(0, 200)})`);
    return made;
  }
}

/** What lib/images/job.ts is to call on every picture that is ready: the picture itself while the look is off. */
export const withPlaces = (made: ImageMade): Promise<ImageMade> => (PLACES_ON ? placeSpots(made) : Promise.resolve(made));

/* ---------- the real thing ---------- */

/** As lib/images/web.ts: https only, no bare addresses or local names, and every redirect is checked the same way. */
const PRIVATE_HOST = /^(localhost|.*\.(local|internal|localhost|lan|home|corp)|\d+(\.\d+){3}|\[.*\])$/i;

async function fromWeb(url: string): Promise<Buffer> {
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(url);
    if (u.protocol !== "https:" || PRIVATE_HOST.test(u.hostname)) throw new Error("not an address we fetch from");
    const res = await fetch(u, { headers: { accept: "image/*", "user-agent": "Mozilla/5.0 (compatible; LearnEase/0.1)" }, redirect: "manual", signal: AbortSignal.timeout(FETCH_MS) });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (next) { await res.body?.cancel().catch(() => {}); url = new URL(next, u).toString(); continue; }
    if (!res.ok || !res.body || !/^image\//i.test(res.headers.get("content-type") ?? "")) throw new Error(`the picture answered ${res.status}`);
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > MAX_BYTES) throw new Error("the picture is too large");
      parts.push(part);
    }
    return Buffer.concat(parts);
  }
  throw new Error("too many redirects");
}

export const placeDeps: PlaceDeps = {
  bytes: async (made) => {
    if (made.source === "web") return fromWeb(made.url);
    const bytes = await storage().get(imageKey(made.asset));
    if (!bytes) throw new Error("the picture's file isn't there");
    return bytes;
  },
  // "router" has the limits a look needs (900 tokens, 8 s, temperature 0); in the call log it is told apart by its nodeKey.
  see: async ({ name, system, user, picture, schema }) => {
    const { text } = await callModel({ role: "router", system, user, picture, affinityKey: "images:places", nodeKey: `picture ${name}`, schema: z.toJSONSchema(schema) as Record<string, unknown> });
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  },
};
