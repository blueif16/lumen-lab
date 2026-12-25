// How well does the look at a picture find its spots (lib/images/places.ts)? Asks the real model about the pictures of
// /dev/images/look, whose places were measured by hand, and says for each spot how far off it was. Two spots of each picture
// are made up: they aren't in it, and must stay without a place.
//   LEARNEASE_DATA_DIR=<your data dir> pnpm exec tsx --env-file=.env.local tests/images/try-places.ts
// Calls Fireworks, so it is a script, never a test. Good enough to turn on (PLACES_ON): every made-up spot without a place, no
// place whose middle is outside the real box, and at least 8 of 10 spots found.
import { PICTURES } from "../../app/dev/images/look/pictures";
import { placeDeps, placeSpots } from "../../lib/images/places";
import type { Box, ImageMade, Spot } from "../../lib/images/schema";

const NOT_THERE = [{ name: "A red bicycle", says: "It isn't there.", look: "a red bicycle" }, { name: "A cat", says: "It isn't there.", look: "a sleeping cat" }];
const inside = (a: Box, b: Box) => { const x = a.x + a.w / 2, y = a.y + a.h / 2; return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; };
const overlap = (a: Box, b: Box) => {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
};

let failed: unknown = null;
const deps = { ...placeDeps, see: async (o: Parameters<typeof placeDeps.see>[0]) => { try { return await placeDeps.see(o); } catch (e) { failed = e; throw e; } } };
let good = 0, wrong = 0, all = 0;
for (const name of ["spots", "find", "chinese", "prints"]) {
  const data = PICTURES[name].data as ImageMade & { spots: Spot[] };
  const t0 = performance.now();
  const out = await placeSpots({ ...data, seen: undefined, spots: [...data.spots.map((s) => ({ ...s, at: undefined, also: undefined })), ...NOT_THERE] } as ImageMade, deps);
  console.log(`\n${name}: ${Math.round(performance.now() - t0)} ms${out.seen ? "" : `, NOT LOOKED AT: ${failed instanceof Error ? failed.message.slice(0, 160) : "see above"}`}`);
  if (!out.seen) continue;
  out.spots!.forEach((s, i) => {
    const real = data.spots[i]?.at;
    // Another one of the same kind is right too, where the measured places have more than one.
    const reals = real ? [real, ...(data.spots[i].also ?? [])] : [];
    if (real) all++;
    const ok = real ? !!s.at && reals.some((r) => inside(s.at!, r)) : !s.at;
    if (real && ok) good++;
    if (s.at && !ok) wrong++;
    console.log(`  ${ok ? "ok   " : s.at ? "WRONG" : "none "} ${s.name}${s.at && real ? `, overlap ${Math.max(...reals.map((r) => overlap(s.at!, r))).toFixed(2)}` : ""}${s.also ? `, and ${s.also.length} more like it` : ""}`);
  });
}
console.log(`\n${good} of ${all} found, ${wrong} wrong marks`);
process.exit(0);
