// A picture on the board (docs/design/widgets.md, "Images"): `{kind: "image", title, data}`. A generated one: he writes what it
// must show, the server makes it (lib/images/resolve.ts) and adds the asset. A web one: he gives its address, or a search the
// server turns into an address; the browser shows it straight from there. Both forms are checked here.
// Since Dec 24 a picture can be looked into (docs/design/picture.md): named spots with a sentence each, spots to find first,
// or two states of one thing behind a divider. He writes what a spot is, never where it is: places come from a look at the
// finished picture (lib/images/places.ts) and hold for that picture only.
import { z } from "zod";

/** The shapes a generated picture can have, and the size we ask the image service for. All fit the board at about 1 to 1.5k. */
export const ASPECTS = {
  "16:9": { width: 1536, height: 864 },
  "3:2": { width: 1536, height: 1024 },
  "1:1": { width: 1024, height: 1024 },
  "3:4": { width: 896, height: 1152 },
} as const;
export type Aspect = keyof typeof ASPECTS;
export const ASPECT_NAMES = Object.keys(ASPECTS) as [Aspect, ...Aspect[]];

/** Exact limits for what he writes. A prompt is a spec of the picture: a few sentences, never an essay. */
export const LIMITS = {
  prompt: { min: 20, max: 1600 },
  query: { min: 2, max: 100 },
  alt: { min: 3, max: 240 },
  caption: { max: 160 },
  /** Up to 8 spots: a name of a word or two, a sentence, and what it looks like (for the look at the picture, and as a hint). */
  spots: { max: 8, name: 40, says: 200, look: { min: 3, max: 120 }, also: 4 },
  find: { min: 3, max: 120 },
  /** The names of the two states a comparison shows ("Healthy", "In an attack"). */
  compareName: 30,
} as const;

/**
 * The look at the finished picture that finds where its spots are (lib/images/places.ts). Off while no model can look: then he
 * isn't told of spots (guide.ts), and a picture that has them anyway shows them without marks. One switch for the server and
 * the page.
 */
export const PLACES_ON: boolean = false;

/**
 * Generated pictures are made sparingly (user, Dec 20: "Don't use it too much"). Each takes tens of seconds and costs a
 * credit; a board is one idea, so three is plenty, and ten over a whole study session. Asking again for a picture the session
 * already has is free. Web pictures are only an address, so they have no limit.
 */
export const IMAGE_LIMITS = { generatedPerBoard: 3, generatedPerSession: 10 } as const;

/** The id of a picture we keep: `img_` and 12 characters, as lib/images/store.ts makes them. */
export const ASSET_ID = /^img_[0-9a-z]{12}$/;

const alt = z.string().trim().min(LIMITS.alt.min).max(LIMITS.alt.max);
const caption = z.string().trim().min(1).max(LIMITS.caption.max).optional();
const webAddress = z.url({ protocol: /^https?$/, error: "An http(s) address." }).max(2000);

/** A box in the picture, as fractions of its width and height from its top left corner. */
export const boxSchema = z.strictObject({
  x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().gt(0).max(1), h: z.number().gt(0).max(1),
}).refine((b) => b.x + b.w <= 1.001 && b.y + b.h <= 1.001, "The box runs out of the picture.");
export type Box = z.infer<typeof boxSchema>;

const spotSchema = z.strictObject({
  name: z.string().trim().min(1).max(LIMITS.spots.name),
  says: z.string().trim().min(1).max(LIMITS.spots.says),
  /** What it looks like in the picture: what is looked for when its place is found, and the hint they get while they search. */
  look: z.string().trim().min(LIMITS.spots.look.min).max(LIMITS.spots.look.max).optional(),
  /** Where it is. Only a look at the finished picture adds it, and it counts only together with `seen` (spotsOf). */
  at: boxSchema.optional(),
  /** The other places where the same thing is seen, such as more footprints: any of them counts as found. */
  also: z.array(boxSchema).max(LIMITS.spots.also).optional(),
});
export type Spot = z.infer<typeof spotSchema>;

const inside = {
  /** The spots, in the order he goes through them. */
  spots: z.array(spotSchema).min(1).max(LIMITS.spots.max).optional(),
  /** A question: the spots stay hidden until they are found. */
  find: z.string().trim().min(LIMITS.find.min).max(LIMITS.find.max).optional(),
  /** Two states of one thing, the first on the left of a divider they drag and the second on its right. */
  compare: z.strictObject({
    names: z.tuple([z.string().trim().min(1).max(LIMITS.compareName), z.string().trim().min(1).max(LIMITS.compareName)]),
    /** The second picture's own address, for web pictures. A generated comparison is one picture in two halves. */
    url: webAddress.optional(),
    link: webAddress.optional(),
  }).optional(),
  /** Which picture the spots' places were seen in (pictureKey). In any other picture they mean nothing. */
  seen: z.strictObject({ of: z.string().max(2000) }).optional(),
};

/** What goes together, for both sources. */
function together(w: { source: "generated" | "web"; url?: string; spots?: Spot[]; find?: string; compare?: { url?: string } }, ctx: z.RefinementCtx) {
  const say = (path: string[], message: string) => ctx.addIssue({ code: "custom", path, message });
  if (w.find && !w.spots) say(["find"], "find needs spots: the things there are to find.");
  if (w.spots && new Set(w.spots.map((s) => s.name.toLowerCase())).size < w.spots.length) say(["spots"], "Two spots have the same name.");
  if (!w.compare) return;
  if (w.spots) say(["compare"], "Either compare or spots, not both in one picture.");
  if (w.source === "generated" && w.compare.url) say(["compare", "url"], "Leave url out: a generated comparison is one picture whose left and right halves are the two states.");
  if (w.source === "web" && !(w.url && w.compare.url)) say(["compare"], "Two web pictures are compared by their addresses, url and compare.url. A search can't find two that match; or generate one picture in two halves.");
}

const generatedFields = z.strictObject({
  source: z.literal("generated"),
  prompt: z.string().trim().min(LIMITS.prompt.min).max(LIMITS.prompt.max),
  alt,
  caption,
  aspect: z.enum(ASPECT_NAMES),
  ...inside,
});

const webFields = z.strictObject({
  source: z.literal("web"),
  /** The picture's own address: one he found while researching, or what a search found. */
  url: webAddress.optional(),
  /** The page the picture is on, shown under it as its source. */
  link: webAddress.optional(),
  /** Words to search the web with, when he has no address. */
  query: z.string().trim().min(LIMITS.query.min).max(LIMITS.query.max).refine((q) => !/[a-z][a-z0-9+.-]*:\/\/|www\./i.test(q), "A search, not a link. Give an address as url.").optional(),
  alt,
  caption,
  ...inside,
});

/** As he writes it: made by our image service from a description. */
export const generatedWrittenSchema = generatedFields.superRefine(together);
/** As he writes it: a picture on the web, by its address or by a search. */
export const webWrittenSchema = webFields.refine((w) => !!w.url || !!w.query, { message: "A url, or a query to search for one.", path: ["url"] }).superRefine(together);

export const imageWrittenSchema = z.discriminatedUnion("source", [generatedWrittenSchema, webWrittenSchema]);
export type ImageWritten = z.infer<typeof imageWrittenSchema>;

/** A generated picture once made: our own asset. */
export const generatedMadeSchema = generatedFields.extend({
  asset: z.string().regex(ASSET_ID),
  width: z.number().int().min(1).max(8192),
  height: z.number().int().min(1).max(8192),
}).superRefine(together);
/** A web picture once it has its address: the browser loads it from there. */
export const webMadeSchema = webFields.extend({ url: webAddress }).superRefine(together);
export const imageMadeSchema = z.discriminatedUnion("source", [generatedMadeSchema, webMadeSchema]);
export type ImageMade = z.infer<typeof imageMadeSchema>;

/** Either form: what checkWidget accepts for `kind: "image"`. A made one is what the page shows. */
export const imageDataSchema = z.union([imageMadeSchema, imageWrittenSchema]);
export type ImageData = z.infer<typeof imageDataSchema>;

export type ImageDataCheck = { ok: true; data: ImageData } | { ok: false; issues: string[] };

/** For checkWidget (lib/widgets): checks an image widget's `data`, written or made. Never throws. */
export function checkImageData(data: unknown): ImageDataCheck {
  const parsed = imageDataSchema.safeParse(data);
  if (parsed.success) return { ok: true, data: settled(parsed.data) };
  // A union reports every branch; the branch for the source he chose says what is wrong.
  const source = (data as { source?: unknown } | null)?.source;
  const branch = source === "generated" || source === "web"
    ? (source === "generated" ? generatedWrittenSchema : webWrittenSchema).safeParse(data)
    : null;
  const issues = (branch && !branch.success ? branch.error.issues : parsed.error.issues)
    .map((i) => `data${i.path.length ? "." + i.path.join(".") : ""}: ${i.message}`);
  return { ok: false, issues: source === "generated" || source === "web" ? issues : ['data.source: "generated" or "web"'] };
}

/* ---------- spots and their places ---------- */

/** Which picture this is, as `seen` names it: our asset, or a web picture's address. null until it is made or found. */
export const pictureKey = (data: ImageData): string | null => ("asset" in data ? data.asset : data.source === "web" ? data.url ?? null : null);

/**
 * Its spots, each with a place only when it was seen in this very picture. A place he made up has no `seen`, and one carried
 * over to another picture has the wrong one: both are dropped, and the spot shows without a mark.
 */
export function spotsOf(data: ImageData): Spot[] {
  const known = !!data.seen && data.seen.of === pictureKey(data);
  return (data.spots ?? []).map(({ at, also, ...s }) => (known && at ? { ...s, at, ...(also?.length ? { also } : {}) } : s));
}

/** Kept without places that aren't this picture's. */
function settled(data: ImageData): ImageData {
  if (!data.spots && !data.seen) return data;
  const { seen, ...rest } = data;
  const spots = spotsOf(data);
  return { ...rest, ...(data.spots ? { spots } : {}), ...(seen && data.spots && seen.of === pictureKey(data) ? { seen } : {}) } as ImageData;
}

/** A made picture with spots nobody has looked for yet. */
export const needsPlaces = (data: ImageData) => !!data.spots && pictureKey(data) !== null && data.seen?.of !== pictureKey(data);

/** What a picture is for: only to look at, spots to go through, spots to find, or two states to compare. */
export type PictureWay = "look" | "spots" | "find" | "compare";
export function wayOf(data: ImageData): PictureWay {
  if (data.compare) return "compare";
  if (!data.spots) return "look";
  // Nothing can be judged as found where no place is known: then the spots are shown.
  return data.find && spotsOf(data).some((s) => s.at) ? "find" : "spots";
}

/**
 * What a picture offers him (the shape of WidgetOffers, lib/widgets/offers.ts): the states he can read, those he can `set`, the
 * actions he can `call` and its own marks. ImageWidget reports the same names when it is ready.
 */
export function pictureOffers(data: ImageData) {
  const n = data.spots?.length ?? 0;
  const state: Record<PictureWay, string[]> = {
    look: ["view"],
    spots: ["view", "spot", "spots", "looked", "done"],
    find: ["view", "spot", "spots", "found", "shown", "misses", "done"],
    compare: ["view", "divider", "done"],
  };
  const way = wayOf(data);
  // Which spots have no mark, so that he doesn't say "look here" about one.
  const unmarked = spotsOf(data).some((s) => !s.at);
  return {
    state: unmarked ? [...state[way], "unmarked"] : state[way],
    settable: (way === "compare" ? { divider: { type: "number", min: 0, max: 100 } }
      : n ? { spot: { type: "number", min: 0, max: n } } : {}) as Record<string, { type: "number"; min: number; max: number }>,
    actions: way === "find" ? ["show"] : way === "spots" ? ["next"] : [],
    marks: way === "find" ? ["done", "stuck"] : way === "look" ? [] : ["done"],
    units: (way === "compare" ? { divider: "%" } : {}) as Record<string, string>,
  };
}

/** Whether a picture's data is ready to show: a generated one has its asset, a web one its address. */
export const isMade = (data: unknown): data is ImageMade => imageMadeSchema.safeParse(data).success;

/** For the page: an image widget that still has to be made or found, or looked at for its spots (it goes to the board's job route). */
export const needsImage = (spec: { kind: string; data: unknown }) =>
  spec.kind === "image" && (!isMade(spec.data) || (PLACES_ON && needsPlaces(spec.data)));
