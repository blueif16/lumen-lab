// A 3D lab's `data` (docs/design/widgets.md, "The insides"): a lab with `"stage": "3d"`. Its controls, readouts and script
// work as a 2D lab's (./schemas.ts); it has no view of 2D units and no handles (the student turns the scene and taps its
// parts), names the assets it uses, and its script may be longer. The frame is public/widget-frame/stage3d.js, the guide
// ./guide3d.ts: change the three together.
import { z } from "zod";
import { ASSET_LIMITS, ASSET_NAME } from "../assets/types";

export const LAB3D_LIMITS = { script: 20_000, assets: ASSET_LIMITS.perLab, controls: 8, readouts: 6 } as const;

/** What a 3D lab's script calls the kit by: the 2D kit's controls and clock (lab.js), and the 3D stage's (stage3d.js). */
export const KIT_3D = [
  "v", "draw", "loop", "on", "show", "set", "deg", "rad", "clamp", "lerp",
  "THREE", "scene", "camera", "orbit", "view", "model", "part", "path", "label", "material", "paint", "cut", "sound", "texture",
  "tap", "box", "ball", "rod", "cone", "group", "line", "arrow", "vec", "color",
] as const;

/** What it takes of ./schemas.ts, handed in so the two files don't import each other. */
interface LabParts {
  slider: z.ZodObject;
  toggle: z.ZodObject;
  button: z.ZodObject;
  readout: z.ZodType;
  niceStep: (span: number) => number;
  onStep: (value: number, min: number, step: number, max: number) => number;
}

type Control =
  | { type: "slider"; id: string; label: string; min: number; max: number; step?: number | null; value?: number | null; unit: string | null }
  | { type: "toggle"; id: string; label: string; value?: boolean | null }
  | { type: "button"; id: string; label: string };
type Readout = { id: string; label: string; unit: string | null; digits: number | null };

/** Whether the script parses, wrapped as the frame wraps it (lab.js), without running it. */
function syntaxError(script: string): string | null {
  try {
    new Function(...KIT_3D, `{ ${script}\n}`);
    return null;
  } catch (e) {
    return e instanceof SyntaxError ? e.message : null;
  }
}

export function makeLab3dSchema(parts: LabParts) {
  const control = z.discriminatedUnion("type", [parts.slider, parts.toggle, parts.button], {
    error: 'type is "slider", "toggle" or "button": a 3D lab has no handles, since the student turns the scene and taps its parts',
  });
  return z
    .object({
      stage: z.literal("3d"),
      /** Our assets by name (lib/assets): the page hands their bytes into the frame. */
      assets: z
        .array(z.string().trim().regex(ASSET_NAME, 'an asset is named in lowercase letters, digits and -, such as "heart-open"'))
        .max(LAB3D_LIMITS.assets, `at most ${LAB3D_LIMITS.assets} assets`)
        .nullish()
        .transform((a) => [...new Set(a ?? [])]),
      controls: z.array(control).max(LAB3D_LIMITS.controls, `at most ${LAB3D_LIMITS.controls} controls`).nullish().transform((c) => (c ?? []) as Control[]),
      readouts: z.array(parts.readout).max(LAB3D_LIMITS.readouts, `at most ${LAB3D_LIMITS.readouts} readouts`).nullish().transform((r) => (r ?? []) as Readout[]),
      script: z.string().trim().min(1, "a lab needs a script that makes its scene").max(LAB3D_LIMITS.script, `at most ${LAB3D_LIMITS.script} characters`),
    })
    .superRefine((lab, ctx) => {
      for (const list of ["controls", "readouts"] as const) {
        const ids = new Set<string>();
        lab[list].forEach(({ id }, i) => {
          if (ids.has(id)) ctx.addIssue({ code: "custom", path: [list, i, "id"], message: `"${id}" is used twice among the ${list}` });
          ids.add(id);
        });
      }
      lab.controls.forEach((c, i) => {
        if (c.type !== "slider") return;
        if (!(c.max > c.min)) ctx.addIssue({ code: "custom", path: ["controls", i, "max"], message: "max must be above min" });
        else if (c.step && c.step > c.max - c.min) ctx.addIssue({ code: "custom", path: ["controls", i, "step"], message: "step must be smaller than max - min" });
      });
      // Names written out in quotes, which would only show as wrong when it runs.
      for (const m of lab.script.matchAll(/\b(show|on|set)\(\s*(["'`])([^"'`]*)\2/g)) {
        const [, fn, , id] = m;
        const known = fn === "show" ? lab.readouts.some((r) => r.id === id) : lab.controls.some((c) => c.id === id);
        if (!known) {
          const list = fn === "show" ? lab.readouts.map((r) => r.id) : lab.controls.map((c) => c.id);
          ctx.addIssue({ code: "custom", path: ["script"], message: `${fn}("${id}") names no ${fn === "show" ? "readout" : "control"}${list.length ? `; there are: ${list.join(", ")}` : ""}` });
        }
      }
      for (const m of lab.script.matchAll(/\b(model|sound|texture)\(\s*(["'`])([^"'`$]*)\2/g)) {
        const [, fn, , name] = m;
        if (!lab.assets.includes(name)) {
          ctx.addIssue({ code: "custom", path: ["assets"], message: `the script uses ${fn}("${name}"), so "${name}" must be in assets${lab.assets.length ? `, which has: ${lab.assets.join(", ")}` : ", which is empty"}` });
        }
      }
      const syntax = syntaxError(lab.script);
      if (syntax) ctx.addIssue({ code: "custom", path: ["script"], message: `doesn't parse: ${syntax}` });
    })
    .transform((lab) => ({
      ...lab,
      controls: lab.controls.map((c) => {
        if (c.type === "slider") {
          const step = c.step ?? parts.niceStep(c.max - c.min);
          return { ...c, step, value: parts.onStep(c.value ?? (c.min + c.max) / 2, c.min, step, c.max) };
        }
        if (c.type === "toggle") return { ...c, value: c.value === true };
        return c;
      }),
    }));
}

export type Lab3dData = z.infer<ReturnType<typeof makeLab3dSchema>>;
