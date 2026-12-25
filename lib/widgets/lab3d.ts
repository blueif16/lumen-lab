// A 3D lab's `data` (docs/design/widgets.md, "The insides"): a lab with `"stage": "3d"`. Its controls, readouts and script
// work as a 2D lab's (./schemas.ts); it has no view of 2D units and no handles (the student turns the scene and taps its
// parts), names the assets it uses, and its script may be longer. `explore` is a lab as data: a model, what there is to know
// about its parts, a walk, things that flow and a practice, which the stage makes by itself, with or without a script. The
// frame is public/widget-frame/stage3d.js, the guide ./guide3d.ts: change the three together.
import { z } from "zod";
import { ASSET_LIMITS, ASSET_NAME } from "../assets/types";

export const LAB3D_LIMITS = {
  script: 20_000, assets: ASSET_LIMITS.perLab, controls: 8, readouts: 6,
  parts: 24, flows: 4, tour: 12, practice: 12, label: 60, title: 80, text: 400, ask: 160,
} as const;
/** The names of the ways to look, the materials and the tools, as the stage has them (stage3d.js: VIEWS, MATERIALS, CUT_SIDES). */
export const VIEWS_3D = ["three-quarter", "front", "back", "left", "right", "top", "bottom"] as const;
export const MATERIALS_3D = ["real", "plate", "solid", "metal", "glass"] as const;
export const TOOLS_3D = ["parts", "xray", "apart", "cut"] as const;
/** What a frame takes of actions (runtime.js): the lab's own come first, and the kit's have the rest. */
const MAX_ACTIONS = 20;

/** What a 3D lab's script calls the kit by: the 2D kit's controls and clock (lab.js), and the 3D stage's (stage3d.js). */
export const KIT_3D = [
  "v", "draw", "loop", "on", "show", "set", "deg", "rad", "clamp", "lerp", "report", "mark", "action",
  "THREE", "scene", "camera", "orbit", "view", "look", "ground", "model", "part", "path", "label", "flow", "process",
  "material", "paint", "cut", "sound", "texture",
  "tap", "box", "ball", "rod", "cone", "gear", "group", "line", "arrow", "vec", "color",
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
/** What the stage makes by itself (its tools, a walk's step, a look at a part): listed for him, not drawn as controls. See ./schemas.ts. */
type Kit = { kit?: true };
type KitControl = Kit & (
  | { type: "slider"; id: string; label: string; min: number; max: number; step: number; value: number; unit: string | null }
  | { type: "toggle"; id: string; label: string; value: boolean }
  | { type: "button"; id: string; label: string });

/* ---------- a lab as data ---------- */

const words = (max: number) => z.string().trim().min(1, "can't be empty").max(max, `at most ${max} characters`);
const plain = (n: string) => n.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "");
/** A part or path by the name its parts file or the script gives it. A name written as words ("Left ventricle") becomes one. */
const plainName = (n: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) ? n : plain(n) || n);
/** Which of these parts a name means, also one written loosely, or the part's label. The same as nameLike in the stage (stage3d.js). */
export const partLike = <T extends { name: string; label?: string | null }>(wanted: string, parts: readonly T[]): T | undefined =>
  parts.find((p) => p.name === wanted) ?? parts.find((p) => plain(p.name) === plain(wanted) || (!!p.label && plain(p.label) === plain(wanted)));
const partName = words(LAB3D_LIMITS.label).transform(plainName);
const cssColor = words(40);
/** How far, in percent. true is the tool's own (half open, all apart), and a share from 0 to 1 is one too. */
const percent = (whole: number) => z.union([z.boolean(), z.number().min(0, "0 or more").max(100, "at most 100, in percent")]).nullish()
  .transform((x) => (x === true ? whole : !x ? 0 : x <= 1 ? Math.max(2, Math.round(x * 100)) : Math.round(x)));
const orName = <K extends string, T extends z.ZodRawShape>(key: K, shape: T) =>
  z.preprocess((x) => (typeof x === "string" ? { [key]: x } : x), z.object({ [key]: partName, ...shape } as { [P in K]: typeof partName } & T));
const nothing = <T extends z.ZodType>(type: T) => type.nullish().transform((x) => x ?? null);

const exploreSchema = z.object({
  /** One of the lab's assets, made and shown without a script. */
  model: nothing(z.string().trim().regex(ASSET_NAME, "the name of one of our models")),
  material: nothing(z.enum(MATERIALS_3D)).transform((m) => (m === "real" ? null : m)),
  color: nothing(cssColor),
  view: nothing(z.enum(VIEWS_3D)),
  /** What they can look at, in the order they go through it. A label or a text here goes before the parts file's. */
  parts: z.array(orName("name", { label: nothing(words(LAB3D_LIMITS.label)), about: nothing(words(LAB3D_LIMITS.text)) })).max(LAB3D_LIMITS.parts, `at most ${LAB3D_LIMITS.parts} parts`).nullish().transform((p) => p ?? []),
  tools: nothing(z.array(z.enum(TOOLS_3D))),
  flows: z.array(orName("path", { label: nothing(words(LAB3D_LIMITS.label)), color: nothing(cssColor), seconds: nothing(z.number().min(1, "1 or more").max(120, "at most 120")) })).max(LAB3D_LIMITS.flows, `at most ${LAB3D_LIMITS.flows} flows`).nullish().transform((f) => f ?? []),
  tour: z.array(z.object({
    title: words(LAB3D_LIMITS.title),
    text: nothing(words(LAB3D_LIMITS.text)),
    look: nothing(partName),
    view: nothing(z.enum(VIEWS_3D)),
    cut: percent(50),
    side: nothing(z.enum(["front", "side", "top"])),
    apart: percent(100),
    xray: z.boolean().nullish().transform((x) => x === true),
    flow: nothing(partName),
  })).max(LAB3D_LIMITS.tour, `at most ${LAB3D_LIMITS.tour} steps`).nullish().transform((t) => t ?? []),
  practice: z.array(orName("part", { ask: nothing(words(LAB3D_LIMITS.ask)), why: nothing(words(LAB3D_LIMITS.text)) })).max(LAB3D_LIMITS.practice, `at most ${LAB3D_LIMITS.practice} parts to find`).nullish().transform((p) => p ?? []),
});
export type Explore3d = z.infer<typeof exploreSchema>;

/**
 * What came in, with the lab's own things only: what the kit added when it was checked before is worked out again, and the
 * model `explore` shows is one of the lab's assets whether it says so or not.
 */
function asWritten(data: unknown): unknown {
  if (typeof data !== "object" || data === null) return data;
  const own = (list: unknown) => (Array.isArray(list) ? list.filter((c) => !(c as Kit | null)?.kit) : list);
  const lab = data as { controls?: unknown; readouts?: unknown; assets?: unknown; explore?: unknown };
  const model = (lab.explore as { model?: unknown } | null | undefined)?.model;
  return {
    ...lab, controls: own(lab.controls), readouts: own(lab.readouts),
    ...(typeof model === "string" && model && (Array.isArray(lab.assets) || !lab.assets) && { assets: [...new Set([...((lab.assets as unknown[] | null) ?? []), model])] }),
  };
}

const count = (script: string, call: string) => [...script.matchAll(new RegExp(`\\b${call}\\(`, "g"))].length;

/** What the stage lets him do and read in this lab, by the names stage3d.js has for them. */
function kitOf(lab: { script: string; controls: Control[]; explore: Explore3d | null }): { controls: KitControl[]; states: string[] } {
  const { script, explore } = lab;
  const withModel = /\bmodel\(/.test(script);
  if (!explore && !withModel) return { controls: [], states: [] };
  const controls: KitControl[] = [];
  const slider = (id: string, label: string, max: number, unit: string | null) => controls.push({ type: "slider", id, label, min: 0, max, step: 1, value: 0, unit });
  const tour = explore?.tour ?? [];
  const flows = [...(explore?.flows.map((f) => f.path) ?? []), ...tour.flatMap((s) => (s.flow ? [s.flow] : []))];
  const tools = explore?.tools ?? null;
  if (tour.length) slider("step", "Step of the walk (0 is before it)", tour.length, null);
  if (!tools || tools.includes("xray") || tour.some((s) => s.xray)) controls.push({ type: "toggle", id: "xray", label: "X-ray", value: false });
  // Only some models come apart, which their parts files know: he is told where the lab counts on it.
  if (tools?.includes("apart") || tour.some((s) => s.apart)) slider("apart", "How far apart", 100, "%");
  if ((!tools || tools.includes("cut") || tour.some((s) => s.cut)) && !count(script, "cut")) slider("cut", "How far cut open", 100, "%");
  if (flows.length || count(script, "flow") || count(script, "process")) {
    slider("time", "How far along what happens is", 100, "%");
    controls.push({ type: "toggle", id: "playing", label: "Playing", value: false });
  }
  const names = explore?.parts.length ? explore.parts.map((p) => ({ name: p.name, label: p.label ?? p.name }))
    : [...new Set([...tour.flatMap((s) => (s.look ? [s.look] : [])), ...(explore?.practice.map((q) => q.part) ?? []), ...[...script.matchAll(/\bpart\(\s*(["'`])((?:(?!\1).){1,60})\1/g)].map((m) => plainName(m[2]))])].map((name) => ({ name, label: name }));
  const buttons: KitControl[] = [];
  if (explore?.practice.length) buttons.push({ type: "button", id: "find", label: "Start the practice" });
  if (names.length) buttons.push({ type: "button", id: "whole", label: "See it whole" });
  // A name the board can send: letters, digits and _, at most 40 with what stands before it.
  for (const { name, label } of names) if (/^\w{1,35}$/.test(name)) buttons.push({ type: "button", id: `look_${name}`, label });
  const left = MAX_ACTIONS - lab.controls.filter((c) => c.type === "button").length - count(script, "action");
  controls.push(...buttons.slice(0, Math.max(0, left)));
  return {
    controls,
    states: ["part", ...(explore?.practice.length ? ["asked", "found", "of", "first_try", "tries", "tapped", "missed"] : []), ...(flows.length ? ["stop"] : [])],
  };
}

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
  return z.preprocess(asWritten, z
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
      explore: exploreSchema.nullish().transform((e) => e ?? null),
      script: z.string().trim().max(LAB3D_LIMITS.script, `at most ${LAB3D_LIMITS.script} characters`).nullish().transform((s) => s ?? ""),
    })
    .superRefine((lab, ctx) => {
      if (!lab.script && !lab.explore?.model) ctx.addIssue({ code: "custom", path: ["script"], message: 'a lab needs a script that makes its scene, or "explore" with a "model" of ours to show' });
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
    .transform((lab) => {
      const own = lab.controls.map((c) => {
        if (c.type === "slider") {
          const step = c.step ?? parts.niceStep(c.max - c.min);
          return { ...c, step, value: parts.onStep(c.value ?? (c.min + c.max) / 2, c.min, step, c.max) };
        }
        if (c.type === "toggle") return { ...c, value: c.value === true };
        return c;
      });
      // A control or readout of the lab's own with one of these names goes first.
      const taken = new Set([...lab.controls, ...lab.readouts].map((c) => c.id));
      const kit = kitOf(lab);
      return {
        ...lab,
        controls: [...own.map((c) => c as typeof c & Kit), ...kit.controls.filter((c) => !taken.has(c.id)).map((c) => ({ ...c, kit: true as const }))],
        readouts: [...lab.readouts.map((r) => r as typeof r & Kit), ...kit.states.filter((id) => !taken.has(id)).map((id) => ({ id, label: id, unit: null, digits: null, kit: true as const }))],
      };
    }));
}

export type Lab3dData = z.infer<ReturnType<typeof makeLab3dSchema>>;
