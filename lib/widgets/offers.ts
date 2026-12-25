// What a widget offers him, read from its spec on the server (docs/design/widgets.md, "What it offers"): the states he can
// read, the ones he can `set`, the actions he can `call` and its marks. The frame lists the same on `ready`
// (public/widget-frame/runtime.js) from what really ran; this is what the server can know before, to check his set and call
// and to tell him in the log. A script's own report('name') and action('name') are found where it names them in quotes.
import type { StateValue, WidgetSpec } from "../board/types";
import { imageDataSchema, pictureOffers } from "../images/schema";
import { DATA_KINDS, isDataKind, type Kind } from "./kinds";
import { flashcards } from "./kinds/flashcards";
import { quiz } from "./kinds/quiz";
import type { LabData } from "./schemas";

export interface WidgetOffers {
  state: string[];
  /** The states `set` can change, and what each takes: a number inside a range, or true or false. */
  settable: Record<string, { type: "number"; min: number; max: number } | { type: "boolean" }>;
  actions: string[];
  marks: string[];
  /** The unit of a state, where the spec gives one: "angle" → "°". */
  units: Record<string, string>;
}

/** The states quiz and flashcards keep by themselves (quiz.js, cards.js), and their own mark. */
export const BUILT_IN = {
  quiz,
  flashcards,
} as const;

/** Names a lab's script gives in quotes: report('range', …) and action('reset', …). */
const named = (script: string, fn: "report" | "action") =>
  [...script.matchAll(new RegExp(`\\b${fn}\\(\\s*(["'\`])([\\w.-]{1,40})\\1`, "g"))].map((m) => m[2]);

const unique = (list: string[]) => [...new Set(list)];

/** Never throws: a spec that didn't pass checkWidget simply offers less. */
export function offersOf(spec: WidgetSpec): WidgetOffers {
  const marks = (spec.marks ?? []).map((m) => m.id);
  if (spec.kind === "quiz" || spec.kind === "flashcards" || isDataKind(spec.kind)) {
    const own: Pick<Kind, "state" | "marks" | "offers"> = isDataKind(spec.kind) ? DATA_KINDS[spec.kind] : BUILT_IN[spec.kind];
    const more = own.offers?.(spec) ?? {};
    return {
      state: unique([...own.state, ...(more.state ?? []), ...Object.keys(more.settable ?? {})]), settable: more.settable ?? {},
      actions: unique(more.actions ?? []), marks: unique([...own.marks, ...marks]), units: more.units ?? {},
    };
  }
  if (spec.kind === "image") {
    // Written, or made already: both say the same about what can be done in it.
    const picture = imageDataSchema.safeParse(spec.data);
    if (!picture.success) return { state: [], settable: {}, actions: [], marks: unique(marks), units: {} };
    const own = pictureOffers(picture.data);
    return { ...own, marks: unique([...own.marks, ...marks]) };
  }
  const data = spec.data as Partial<LabData>;
  const controls = Array.isArray(data.controls) ? data.controls : [];
  const readouts = Array.isArray(data.readouts) ? data.readouts : [];
  const script = typeof data.script === "string" ? data.script : "";
  const state: string[] = [];
  const settable: WidgetOffers["settable"] = {};
  const actions: string[] = [];
  const units: Record<string, string> = {};
  for (const c of controls) {
    if (c.type === "slider") {
      state.push(c.id);
      settable[c.id] = { type: "number", min: c.min, max: c.max };
      if (c.unit) units[c.id] = c.unit;
    } else if (c.type === "toggle") {
      state.push(c.id);
      settable[c.id] = { type: "boolean" };
    } else if (c.type === "handle") {
      for (const axis of ["x", "y"] as const) {
        const name = `${c.id}.${axis}`;
        state.push(name);
        const area = c.area?.[axis];
        settable[name] = { type: "number", min: area?.[0] ?? -Infinity, max: area?.[1] ?? Infinity };
      }
    } else if (c.type === "button") {
      // How often it was pressed: he can read it, and press it with call.
      state.push(c.id);
      actions.push(c.id);
    }
  }
  for (const r of readouts) {
    // As lab.js names it: a readout that shares its control's id is "speed_shown".
    const name = controls.some((c) => c.id === r.id) ? `${r.id}_shown` : r.id;
    state.push(name);
    if (r.unit) units[name] = r.unit;
  }
  state.push(...named(script, "report"));
  actions.push(...named(script, "action"));
  return { state: unique(state), settable, actions: unique(actions), marks: unique(marks), units };
}

/** A value with its unit, the way he reads it: "45°", "12.5 m", "true". */
export function valueText(value: StateValue, unit?: string): string {
  const text = typeof value === "string" ? `"${value}"` : String(value);
  if (!unit || typeof value !== "number") return text;
  return /^(°|%|′|″)/.test(unit) ? `${text}${unit}` : `${text} ${unit}`;
}
