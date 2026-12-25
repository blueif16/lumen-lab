// The widget kind "concepts". Ideas and the named links between them, laid out by the kit: they follow it, and put in links that are missing.
// Everything about it on the server's side is in this file; its frame is public/widget-frame/concepts.js and concepts.css.
import { z } from "zod";
import type { Kind } from "./kind";

const schema = z.object({ notBuiltYet: z.never({ error: "this kind of widget isn't there yet" }) });

export const concepts: Kind = {
  schema,
  guide: "",
  state: [],
  marks: [],
};
