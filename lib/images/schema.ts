// A picture on the board (docs/design/widgets.md, "Images"): `{kind: "image", title, data}`. He writes what it must show; the
// server makes it or finds it (lib/images/resolve.ts) and adds the asset. Both forms are checked here.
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
 * credit; a board is one idea, so three is plenty, and ten over a whole study session. Web pictures cost nothing but
 * Commons' goodwill, so only a high ceiling against loops. Asking again for a picture the session already has is free.
 */
export const IMAGE_LIMITS = { generatedPerBoard: 3, generatedPerSession: 10, webPerBoard: 12 } as const;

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

/** As he writes it: found on Wikimedia Commons by a search. He never gives a URL. */
export const webWrittenSchema = z.strictObject({
  source: z.literal("web"),
  query: z.string().trim().min(LIMITS.query.min).max(LIMITS.query.max).refine((q) => !/[a-z][a-z0-9+.-]*:\/\/|www\./i.test(q), "A search, not a link."),
  alt,
  caption,
});

export const imageWrittenSchema = z.discriminatedUnion("source", [generatedWrittenSchema, webWrittenSchema]);
export type ImageWritten = z.infer<typeof imageWrittenSchema>;

/** Who made a web picture and under which licence: always shown with it, with a link to its page. */
export const creditSchema = z.strictObject({
  author: z.string().min(1).max(200),
  /** As Commons names it: "CC BY-SA 4.0", "Public domain", "CC0". */
  licence: z.string().min(1).max(60),
  licenceUrl: z.url().max(300).nullable(),
  /** The file's page on Commons, where the full credit is. */
  page: z.url().max(400),
  /** The file's name on Commons, without "File:". */
  file: z.string().min(1).max(240),
});
export type Credit = z.infer<typeof creditSchema>;

const made = {
  asset: z.string().regex(ASSET_ID),
  width: z.number().int().min(1).max(8192),
  height: z.number().int().min(1).max(8192),
};

export const generatedMadeSchema = generatedWrittenSchema.extend(made);
export const webMadeSchema = webWrittenSchema.extend({ ...made, credit: creditSchema });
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

/** Whether a picture's data already has its asset. */
export const isMade = (data: unknown): data is ImageMade => imageMadeSchema.safeParse(data).success;

/** For the page: an image widget that still has to be made or found (it goes to the board's job route). */
export const needsImage = (spec: { kind: string; data: unknown }) => spec.kind === "image" && !isMade(spec.data);
