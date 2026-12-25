// The passages one unit of a course is written from: the pages its slides are about, whole.
import { findPassages } from "./find";
import { sizeOf, slices } from "./text";
import type { Passage } from "./types";

/** Passages looked at for each slide, best first. */
const PER_SLIDE = 6;
/** Pages named in a slide's point, such as "(p. 12)" or "pp. 12–14", in the ways the planner may write them. */
const PAGES = /(?:\bpp?\.|\bpages?\b|\bS\.|\bSeiten?\b|第)\s*(\d{1,4})(?:\s*[-–—至到]\s*(\d{1,4}))?/giu;

export function pagesNamed(text: string): number[] {
  return [...text.matchAll(PAGES)].flatMap(([, from, to]) => {
    const [a, b] = [Number(from), Math.min(Number(to ?? from), Number(from) + 20)];
    return Array.from({ length: Math.max(1, b - a + 1) }, (_, i) => a + i);
  });
}

/**
 * `all`: the document without its asides, longer than `max` characters. For each slide the passages that fit its title and
 * point best, then the pages they are on, then what stands around those, until `max` is full: first the best of every
 * slide, so no slide goes without. When nothing fits, such as in a plan written in another language, the unit gets the part
 * of the document that lies as far into it as the unit lies into the course.
 */
export async function unitPassages(courseId: string, all: Passage[], sections: { title: string; point: string }[], place: { n: number; of: number }, max: number): Promise<Passage[]> {
  const at = new Map(all.map((p, i) => [p.n, i]));
  const named = sections.map((s) => pagesNamed(s.point));
  const found = await Promise.all(sections.map((s, i) => findPassages(courseId, `${s.title}\n${s.point}`, { limit: PER_SLIDE, near: named[i], leastShare: 0.15 })));

  const chosen = new Set<number>();
  // Page marks and headings take a little room too.
  let room = max * 0.96;
  const take = (i: number | undefined) => {
    if (i === undefined || i < 0 || i >= all.length || chosen.has(i)) return;
    const size = sizeOf([all[i]]) + 14;
    if (size > room) return;
    chosen.add(i);
    room -= size;
  };
  const pageOf = new Map<number, number[]>();
  all.forEach((p, i) => { for (let n = p.page ?? 0; p.page !== null && n <= (p.pageEnd ?? p.page); n++) pageOf.set(n, [...(pageOf.get(n) ?? []), i]); });

  // The pages a slide names, which are what the planner had in front of them.
  for (const pages of named) for (const n of pages) for (const i of pageOf.get(n) ?? []) take(i);
  const ranks = Array.from({ length: PER_SLIDE }, (_, r) => found.map((f) => f[r]).filter(Boolean));
  const seeds: number[] = [];
  for (const rank of ranks) {
    for (const m of rank) { const i = at.get(m.n); if (i !== undefined) { seeds.push(i); take(i); } }
    for (const m of rank) for (let n = m.page ?? 0; m.page !== null && n <= (m.pageEnd ?? m.page); n++) for (const i of pageOf.get(n) ?? []) take(i);
  }
  if (!chosen.size) {
    const part = slices(all, place.of)[Math.min(place.n, place.of) - 1] ?? all;
    for (const p of part) take(at.get(p.n));
  }
  // What is left goes to what stands around them, a step further out each time, the best ones first.
  const around = seeds.length ? seeds : [...chosen];
  for (let step = 1; step <= 40 && room > 400; step++) for (const i of around) { take(i + step); take(i - step); }
  return [...chosen].sort((a, b) => a - b).map((i) => all[i]);
}
