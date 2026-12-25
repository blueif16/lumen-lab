// What the last slide is the end of: the whole course, or one unit of a course that is planned in units (docs/design/return.md).
import type { UnitInLesson } from "@/lib/roadmap/types";
import type { LessonPlace, TreeNode } from "@/lib/types";

export interface EndOf {
  /** The unit that ends here, when there's one after it. null: nothing comes after this. */
  unit: number | null;
  /** The unit after it, which isn't in this lesson yet. */
  next: UnitInLesson | null;
  /** How many slides it has, and the ones they haven't finished, in order. */
  slides: number;
  open: TreeNode[];
}

export function endOf(units: UnitInLesson[] | undefined, nodes: TreeNode[], places: Record<string, LessonPlace>): EndOf {
  const all = nodes.filter((n) => n.kind === "trunk"), last = all.at(-1)?.slideId;
  const unit = last ? units?.find((u) => u.slideIds.includes(last)) : undefined;
  const next = (unit && units!.find((u) => u.n === unit.n + 1)) ?? null;
  const own = next ? all.filter((n) => n.slideId && unit!.slideIds.includes(n.slideId)) : all;
  return { unit: next && unit!.n, next, slides: own.length, open: own.filter((n) => !places[n.id]?.done) };
}

/** Where they go for the next unit. study: into it. course: to the course's page, where it can be made. null: they can only wait. */
export function wayOn({ status, opensAt }: UnitInLesson, now: number): "study" | "course" | null {
  if (status === "ready") return "study";
  return status === "failed" || (status === "planned" && (opensAt === null || opensAt <= now)) ? "course" : null;
}
