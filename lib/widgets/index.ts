// The widget protocol, v1 (docs/design/board.md). What every lane uses: checkWidget and WIDGET_KIT_MD here, and
// <WidgetFrame> in components/widget. The kinds' schemas are in ./schemas.ts, the guide in ./guide.ts, the frame's document
// in ./srcdoc.ts and the frame itself in public/widget-frame/.
import type { z } from "zod";
import { widgetSpecSchema, type WidgetSpec } from "../board/types";
import { checkImageData } from "../images/schema";
import { offersOf } from "./offers";
import { DATA_SCHEMAS } from "./schemas";

export { WIDGET_KIT_MD } from "./guide";
export { assetListMd, LAB_3D_MD } from "./guide3d";
export { DATA_SCHEMAS, LIMITS } from "./schemas";
export { offersOf, valueText, type WidgetOffers } from "./offers";
export type { FlashcardsData, LabControl, LabData, QuizData } from "./schemas";
export type { Lab3dData } from "./lab3d";

export type WidgetCheck = { ok: true; spec: WidgetSpec } | { ok: false; issues: string[] };

const MAX_ISSUES = 8;

/** Where it is and what's wrong, for the model to fix: `data.controls.1.max: max must be above min`. */
function describe(issue: z.core.$ZodIssue, under: string[] = []): string {
  const path = [...under, ...issue.path.map(String)].join(".");
  return path ? `${path}: ${issue.message}` : issue.message;
}

/** A mark that watches a state the widget doesn't have never fires, and nobody would know: it's said here instead. */
function markIssues(spec: WidgetSpec): string[] {
  const offers = offersOf(spec);
  const issues: string[] = [];
  const ids = new Set<string>();
  (spec.marks ?? []).forEach((m, i) => {
    if (ids.has(m.id)) issues.push(`marks.${i}.id: "${m.id}" is used twice`);
    ids.add(m.id);
    if (!m.when) return;
    if (!offers.state.includes(m.when.state)) {
      issues.push(`marks.${i}.when.state: "${m.when.state}" is no state of this ${spec.kind}; it has ${offers.state.join(", ") || "none"}`);
    } else if (m.when.op !== "reach" && typeof m.when.value !== "number") {
      issues.push(`marks.${i}.when: ${m.when.op} compares numbers; for true, false or a text use "reach"`);
    }
  });
  if (spec.kind === "lab" && typeof spec.data.script === "string") {
    for (const [, , id] of spec.data.script.matchAll(/\bmark\(\s*(["'`])([^"'`]*)\1/g)) {
      if (!offers.marks.includes(id)) issues.push(`script: mark("${id}") names no mark; ${offers.marks.length ? `the marks are ${offers.marks.join(", ")}` : `add {"id": "${id}", "when": null, "note": "…"} to "marks"`}`);
    }
  }
  return issues;
}

/**
 * Checks a widget as the companion wrote it against its kind's schema, before anyone sees it. Never throws. The spec it
 * gives back is the one to show: its data is filled in where the model could leave things out (a slider's step, a handle's
 * area) and put right where that needs no guess (a slider's value outside its range).
 */
export function checkWidget(value: unknown): WidgetCheck {
  try {
    const parsed = widgetSpecSchema.safeParse(value);
    if (!parsed.success) return { ok: false, issues: parsed.error.issues.slice(0, MAX_ISSUES).map((i) => describe(i)) };
    // A picture has no script and no frame: its data is what to make (a prompt or a search), or what was made (lib/images).
    if (parsed.data.kind === "image") {
      const image = checkImageData(parsed.data.data);
      return image.ok ? { ok: true, spec: { ...parsed.data, data: image.data as Record<string, unknown> } } : { ok: false, issues: image.issues.slice(0, MAX_ISSUES) };
    }
    const data = DATA_SCHEMAS[parsed.data.kind].safeParse(parsed.data.data);
    if (!data.success) return { ok: false, issues: data.error.issues.slice(0, MAX_ISSUES).map((i) => describe(i, ["data"])) };
    const spec = { ...parsed.data, data: data.data as Record<string, unknown> };
    const marks = markIssues(spec);
    if (marks.length) return { ok: false, issues: marks.slice(0, MAX_ISSUES) };
    return { ok: true, spec };
  } catch (e) {
    return { ok: false, issues: [`The widget couldn't be read: ${e instanceof Error ? e.message : String(e)}`] };
  }
}
