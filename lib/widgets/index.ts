// The widget protocol, v1 (docs/design/board.md). Lane `widgets` owns this folder and replaces this stub; the signatures stay.
import { widgetSpecSchema, type WidgetSpec } from "../board/types";

export type WidgetCheck = { ok: true; spec: WidgetSpec } | { ok: false; issues: string[] };

/** Checks a widget as the companion wrote it against its kind's schema, before anyone sees it. Never throws. */
export function checkWidget(value: unknown): WidgetCheck {
  const parsed = widgetSpecSchema.safeParse(value);
  return parsed.success ? { ok: true, spec: parsed.data } : { ok: false, issues: parsed.error.issues.map((i) => i.message) };
}

/** How to write each kind of widget, for his prompt: like SLIDE_TEMPLATES_MD for slides. It goes into the cached part. */
export const WIDGET_KIT_MD = "(The widget kinds and how to write them come here: lane `widgets`.)";
