// What a step does besides speaking: from what the model wrote to what the page can do.
import { createHash } from "node:crypto";
import { FORMAT_INFO } from "../formats";
import { nearestOn } from "../interactions";
import type { Format, LessonStep, StepAct } from "../types";
import type { NewStep, WrittenAct } from "./lesson";

export interface Doing {
  /** The student hasn't switched it off. */
  isOn: (format: Format) => boolean;
  /** Starts this slide and gives its id. null: not one more. */
  make?: (slide: { format: Format; title: string; brief: string }) => string | null;
  /** The id of the slide with this label, if they can go there. */
  go?: (label: string) => string | null;
  /** Keeps this for every later lesson and answer. */
  remember?: (text: string) => void;
}

/** The model has its habits about where the right answer goes, so the order comes from the words. It's the same every time. */
const shuffled = <T extends { label: string }>(options: T[]): T[] => {
  const rank = ({ label }: T) => createHash("sha256").update(label).digest("hex");
  return options.toSorted((a, b) => (rank(a) < rank(b) ? -1 : 1));
};

/** The slide this format makes, or the nearest one that's on. null: it's words now. */
export function slideFormat(format: Format, isOn: Doing["isOn"]): Format | null {
  const nearest = nearestOn(format, isOn);
  return FORMAT_INFO[nearest].template ? nearest : null;
}

function actFor(act: WrittenAct, { isOn, make, go, remember }: Doing): StepAct | null {
  switch (act.type) {
    case "choose":
      return { ...act, options: shuffled(act.options) };
    case "offer":
      // Without its format it's still a question worth asking.
      return { ...act, options: act.options.map((o) => ({ ...o, format: o.format && isOn(o.format) && FORMAT_INFO[o.format].template ? o.format : null })) };
    case "make": {
      const format = slideFormat(act.format, isOn);
      const nodeId = format && make?.({ format, title: act.title, brief: act.brief });
      return nodeId ? { type: "make", nodeId } : null;
    }
    case "go": {
      const label = act.slide.match(/\d+(\.\w+)*/)?.[0];
      const nodeId = label && go?.(label.toLowerCase());
      return nodeId ? { type: "go", nodeId, stepId: null } : null;
    }
    case "remember":
      remember?.(act.text);
      return remember ? act : null;
    default: // reply and draw are as they are
      return act;
  }
}

/** A step as the page gets it. When what it does can't be done, it keeps its sentence, because that still helps. */
export function playable({ act, ...step }: NewStep, doing: Doing): Omit<LessonStep, "id" | "detour"> {
  const does = act && actFor(act, doing);
  return { ...step, ...(does && { act: does }) };
}
