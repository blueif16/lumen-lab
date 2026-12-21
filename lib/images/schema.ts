// A picture on the board (docs/design/widgets.md, "Images"): `{kind: "image", title, data}`. A generated one: he writes what it
// must show, the server makes it (lib/images/resolve.ts) and adds the asset. A web one: he gives its address, or a search the
// server turns into an address; the browser shows it straight from there. Both forms are checked here.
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
} as const;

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

/** As he writes it: made by our image service from a description. */
export const generatedWrittenSchema = z.strictObject({
  source: z.literal("generated"),
  prompt: z.string().trim().min(LIMITS.prompt.min).max(LIMITS.prompt.max),
  alt,
  caption,
  aspect: z.enum(ASPECT_NAMES),
});

const webAddress = z.url({ protocol: /^https?$/, error: "An http(s) address." }).max(2000);
const webFields = {
  source: z.literal("web"),
  /** The picture's own address: one he found while researching, or what a search found. */
  url: webAddress.optional(),
  /** The page the picture is on, shown under it as its source. */
  link: webAddress.optional(),
  /** Words to search the web with, when he has no address. */
  query: z.string().trim().min(LIMITS.query.min).max(LIMITS.query.max).refine((q) => !/[a-z][a-z0-9+.-]*:\/\/|www\./i.test(q), "A search, not a link. Give an address as url.").optional(),
  alt,
  caption,
};

/** As he writes it: a picture on the web, by its address or by a search. */
export const webWrittenSchema = z.strictObject(webFields).refine((w) => !!w.url || !!w.query, { message: "A url, or a query to search for one.", path: ["url"] });

export const imageWrittenSchema = z.discriminatedUnion("source", [generatedWrittenSchema, webWrittenSchema]);
export type ImageWritten = z.infer<typeof imageWrittenSchema>;

/** A generated picture once made: our own asset. */
export const generatedMadeSchema = generatedWrittenSchema.extend({
  asset: z.string().regex(ASSET_ID),
  width: z.number().int().min(1).max(8192),
  height: z.number().int().min(1).max(8192),
});
/** A web picture once it has its address: the browser loads it from there. */
export const webMadeSchema = z.strictObject({ ...webFields, url: webAddress });
export const imageMadeSchema = z.discriminatedUnion("source", [generatedMadeSchema, webMadeSchema]);
export type ImageMade = z.infer<typeof imageMadeSchema>;

/** Either form: what checkWidget accepts for `kind: "image"`. A made one is what the page shows. */
export const imageDataSchema = z.union([imageMadeSchema, imageWrittenSchema]);
export type ImageData = z.infer<typeof imageDataSchema>;

export type ImageDataCheck = { ok: true; data: ImageData } | { ok: false; issues: string[] };

/** For checkWidget (lib/widgets): checks an image widget's `data`, written or made. Never throws. */
export function checkImageData(data: unknown): ImageDataCheck {
  const parsed = imageDataSchema.safeParse(data);
  if (parsed.success) return { ok: true, data: parsed.data };
  // A union reports every branch; the branch for the source he chose says what is wrong.
  const source = (data as { source?: unknown } | null)?.source;
  const branch = source === "generated" || source === "web"
    ? (source === "generated" ? generatedWrittenSchema : webWrittenSchema).safeParse(data)
    : null;
  const issues = (branch && !branch.success ? branch.error.issues : parsed.error.issues)
    .map((i) => `data${i.path.length ? "." + i.path.join(".") : ""}: ${i.message}`);
  return { ok: false, issues: source === "generated" || source === "web" ? issues : ['data.source: "generated" or "web"'] };
}

/** Whether a picture's data is ready to show: a generated one has its asset, a web one its address. */
export const isMade = (data: unknown): data is ImageMade => imageMadeSchema.safeParse(data).success;

/** For the page: an image widget that still has to be made or found (it goes to the board's job route). */
export const needsImage = (spec: { kind: string; data: unknown }) => spec.kind === "image" && !isMade(spec.data);
