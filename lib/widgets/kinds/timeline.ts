// The widget kind "timeline". What happened when, on a line to scale: they walk along it, open what happened, and place events themselves.
// Everything about it on the server's side is in this file; its frame is public/widget-frame/timeline.js and timeline.css.
import { z } from "zod";
import type { Kind } from "./kind";

const schema = z.object({ notBuiltYet: z.never({ error: "this kind of widget isn't there yet" }) });

export const timeline: Kind = {
  schema,
  guide: "",
  state: [],
  marks: [],
};
