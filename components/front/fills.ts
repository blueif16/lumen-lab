// A course's colour, the same on its card and at the top of its own page. The student's own courses are yellow, like the box
// their slides went into (docs/UI.md); the colours of ours only tell them apart, as course covers may.
import { starters } from "@/lib/catalog";

const OURS = ["var(--color-answer)", "var(--color-companion)", "var(--color-slide)"];

export const courseFill = (slug: string | null) =>
  slug ? OURS[Math.max(0, starters().findIndex((e) => e.slug === slug)) % OURS.length] : "var(--color-you)";
