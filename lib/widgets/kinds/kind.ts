// What a kind of widget made of data alone brings (docs/design/widgets.md, "A new kind"): one file per kind, all of it in one place.
import type { z } from "zod";
import type { WidgetSpec } from "../../board/types";

export interface Kind {
  /** What its `data` may hold. Fills in what the model can leave out, and says what to change for the rest. */
  schema: z.ZodType;
  /** How the model writes one, with an example from an everyday subject. "" while the kind isn't ready: he is never told of it. */
  guide: string;
  /** The states it keeps by itself, for him to read, and its own marks. */
  state: readonly string[];
  marks: readonly string[];
  /** What this one offers besides, read from its data: states he can `set`, actions he can `call`, units. */
  offers?: (spec: WidgetSpec) => {
    state?: string[]; actions?: string[]; units?: Record<string, string>;
    settable?: Record<string, { type: "number"; min: number; max: number } | { type: "boolean" }>;
  };
}
