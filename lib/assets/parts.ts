// The parts file that goes with a model (docs/design/lab3d.md): the model's named points (chambers, vessels,
// valves, walls) and named paths (a drop's route), in the model's own coordinates, so a lab can point at them, label them,
// let the student tap them and move something along a path. The 3D kit (public/widget-frame/stage3d.js) reads it with
// part(name) and path(name); the page hands it into the frame next to the model's bytes.
//
// Coordinates are those of the glTF scene as the file has it: the space of its root, before the kit fits the model into the
// lab. Compressing a model (meshopt, quantization) moves its meshes' own coordinates but not these, so a parts file stays
// right after gltf-transform or gltfpack.
import { z } from "zod";

export const PARTS_LIMITS = { points: 120, paths: 24, pathPoints: 600, label: 60, about: 300, carries: 40, node: 120, file: 256 * 1024 } as const;

/** A name a script uses: part('left_ventricle'). */
export const PART_NAME = /^[a-z][a-z0-9_]{0,39}$/;
const partName = z.string().regex(PART_NAME, 'a name is lowercase letters, digits and _, starting with a letter, such as "left_ventricle"');
const num = z.number({ error: "a number" }).refine(Number.isFinite, "a finite number");
const vec3 = z.tuple([num, num, num], { error: "[x, y, z], three numbers" });
const way = vec3.refine((v) => v.some((n) => n !== 0), "can't be [0, 0, 0]");
const words = (max: number) => z.string().trim().min(1, "can't be empty").max(max, `at most ${max} characters`);

const point = z.object({
  /** What the student reads: "Left ventricle". */
  label: words(PARTS_LIMITS.label),
  /** Where it is, in the model's own coordinates. */
  at: vec3,
  /** The model's node (mesh) that is this part, by its name in the glTF: tapping it picks the part, and it can light up. */
  node: z.string().trim().min(1).max(PARTS_LIMITS.node).nullish().transform((n) => n ?? null),
  /** One or two sentences on what it is or does, for him and for the lab. */
  about: words(PARTS_LIMITS.about).nullish().transform((a) => a ?? null),
  /**
   * Which way and how far its node goes when the model is taken all the way apart, in the model's own coordinates: half apart
   * is half of it. It has to come clear of its neighbours. Without one, the kit moves it away from the middle by itself.
   */
  apart: way.nullish().transform((v) => v ?? null),
  /** The side it is best seen from, as a direction from the part towards the camera: [0, 0, 1] is from the front. */
  from: way.nullish().transform((v) => v ?? null),
});

const route = z.object({
  label: words(PARTS_LIMITS.label),
  /** The way through, in the model's own coordinates. The kit draws a smooth curve through them. */
  points: z.array(vec3).min(2, "a path needs at least 2 points").max(PARTS_LIMITS.pathPoints, `at most ${PARTS_LIMITS.pathPoints} points`),
  /** A loop: the end joins the start. */
  closed: z.boolean().nullish().transform((c) => c === true),
  /** The points it passes, in order, by name: "right_atrium", "tricuspid_valve", … */
  through: z.array(partName).max(PARTS_LIMITS.points).nullish().transform((t) => t ?? []),
  about: words(PARTS_LIMITS.about).nullish().transform((a) => a ?? null),
  /** What goes along it, in a word or two: "Light", "Blood rich in oxygen". */
  carries: words(PARTS_LIMITS.carries).nullish().transform((c) => c ?? null),
  /** The colour of what goes along it, so blood is red and water is blue in every lab. */
  color: z.string().regex(/^#[0-9a-f]{6}$/i, 'a colour is #rrggbb, such as "#d64533"').nullish().transform((c) => c ?? null),
});

const named = <T extends z.ZodType>(item: T, max: number, what: string) =>
  z.record(z.string(), item).superRefine((all, ctx) => {
    const names = Object.keys(all);
    if (names.length > max) ctx.addIssue({ code: "custom", message: `at most ${max} ${what}` });
    for (const name of names) if (!PART_NAME.test(name)) ctx.addIssue({ code: "custom", path: [name], message: `"${name}": a name is lowercase letters, digits and _, starting with a letter` });
  });

export const partsFileSchema = z
  .object({
    version: z.literal(1, { error: 'version is 1' }),
    /** The unit one coordinate is, if the model has one: "m", "cm", "mm". */
    unit: z.enum(["m", "cm", "mm"]).nullish().transform((u) => u ?? null),
    points: named(point, PARTS_LIMITS.points, "points").nullish().transform((p) => p ?? {}),
    paths: named(route, PARTS_LIMITS.paths, "paths").nullish().transform((p) => p ?? {}),
  })
  .superRefine((file, ctx) => {
    for (const [name, p] of Object.entries(file.points)) {
      if (p.apart && !p.node) ctx.addIssue({ code: "custom", path: ["points", name, "apart"], message: `"${name}" can only come apart if it has a node, the piece of the model that moves` });
    }
    for (const name of Object.keys(file.paths)) {
      if (Object.hasOwn(file.points, name)) ctx.addIssue({ code: "custom", path: ["paths", name], message: `"${name}" is both a point and a path; a name is one or the other` });
      file.paths[name].through.forEach((p, i) => {
        if (!Object.hasOwn(file.points, p)) ctx.addIssue({ code: "custom", path: ["paths", name, "through", i], message: `"${p}" isn't one of the points` });
      });
    }
  });

export type PartsFile = z.infer<typeof partsFileSchema>;

/** Reads a parts file from its text. Never throws: what's wrong, with where, for whoever wrote it. */
export function readPartsFile(text: string): { ok: true; parts: PartsFile } | { ok: false; issues: string[] } {
  if (text.length > PARTS_LIMITS.file) return { ok: false, issues: [`a parts file is at most ${PARTS_LIMITS.file / 1024} KB`] };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { ok: false, issues: [`not JSON: ${(e as Error).message}`] };
  }
  const parsed = partsFileSchema.safeParse(json);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.slice(0, 8).map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)) };
  return { ok: true, parts: parsed.data };
}
