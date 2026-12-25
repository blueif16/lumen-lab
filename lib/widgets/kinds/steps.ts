// The widget kind "steps". A problem worked out line by line: they see each line come, say what comes next, and do more of it themselves each time.
// Everything about it on the server's side is in this file; its frame is public/widget-frame/steps.js and steps.css.
import { z } from "zod";
import type { Kind } from "./kind";

const schema = z.object({ notBuiltYet: z.never({ error: "this kind of widget isn't there yet" }) });

export const steps: Kind = {
  schema,
  guide: "",
  state: [],
  marks: [],
};
