// The widget kind "graph". Functions, points and data on axes: formulas as text, sliders for their letters, no script.
// Everything about it on the server's side is in this file; its frame is public/widget-frame/graph.js and graph.css.
import { z } from "zod";
import type { Kind } from "./kind";

const schema = z.object({ notBuiltYet: z.never({ error: "this kind of widget isn't there yet" }) });

export const graph: Kind = {
  schema,
  guide: "",
  state: [],
  marks: [],
};
