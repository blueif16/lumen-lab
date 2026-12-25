// Scenes: is what is drawn true? The shapes of every gallery scene are measured, in pixels, and held against the physics or the
// mathematics worked out here a second time, so a wrong sign in the engine can't agree with itself.
import { describe, expect, it, vi } from "vitest";
import { SCENES, slideOf } from "@/app/design/scenes/examples";
import { checkScene, sceneEngine, SCENES_MD, sceneWords, type SceneDrawing, type SceneShape } from "@/lib/slide-kit/scenes";
import { checkSlide, textBlocks } from "@/lib/validate";

// Every state of every scene is drawn at several sizes: seconds of work, and more while other things run on the machine.
vi.setConfig({ testTimeout: 60_000 });

type P = number[];
const RAD = Math.PI / 180;
const SIZE = { w: 1110, h: 790 };
const scene = (id: string) => SCENES.find((s) => s.id === id)!;
/** The drawing as it opens, and at each step. */
const drawn = (id: string, size = SIZE) => sceneEngine.drawAll(scene(id).scene, size, undefined, scene(id).lang ?? "en");

const sub = (a: P, b: P) => [a[0] - b[0], a[1] - b[1]];
const far = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Degrees between two directions. */
const angle = (u: P, v: P) => Math.acos(Math.min(1, Math.max(-1, (u[0] * v[0] + u[1] * v[1]) / Math.hypot(...u) / Math.hypot(...v)))) / RAD;
const area = (p: P[]) => Math.abs(p.reduce((n, a, i) => { const b = p[(i + 1) % p.length]; return n + a[0] * b[1] - a[1] * b[0]; }, 0)) / 2;
const middle = (p: P[]) => [0, 1].map((k) => p.reduce((n, a) => n + a[k], 0) / p.length);
const own = (d: SceneDrawing, part: string) => d.shapes.filter((s) => s.part === part);
/** A line of a part, from its first point to its last. The arrowhead halfway along a ray is drawn as a second, "ghost" line. */
const line = (d: SceneDrawing, part: string, nth = 0) => {
  const found = own(d, part).filter((s) => s.points && !s.closed && !s.ghost)[nth];
  if (!found) throw new Error(`No line in ${part}. There is: ${[...d.parts.keys()].join(", ")}`);
  const [a, b] = [found.points![0], found.points!.at(-1)!];
  return { a, b, d: sub(b, a), points: found.points!, long: far(a, b) };
};
const polygons = (d: SceneDrawing, part: string) => own(d, part).filter((s) => s.closed).map((s) => s.points!);
const circles = (d: SceneDrawing, part: string) => own(d, part).filter((s) => s.c);
const near = (a: number, b: number, off = 0.5) => expect(Math.abs(a - b), `${a} and ${b}`).toBeLessThanOrEqual(off);
const UP = [0, -1], DOWN = [0, 1], RIGHT = [1, 0];

describe("every scene of the gallery", () => {
  it("covers every kind there is", () => {
    expect(SCENES.length).toBeGreaterThanOrEqual(24);
    expect(new Set(SCENES.map((s) => s.scene.draw))).toEqual(new Set(Object.keys(sceneEngine.kinds)));
  });
  it.each(SCENES.map((s) => [s.id, s] as const))("%s passes the checks, and its names never touch", (_, s) => {
    expect(checkScene(JSON.stringify(s.scene), s.lang)).toEqual([]);
    for (const size of [SIZE, { w: 1110, h: 645 }, { w: 1000, h: 700 }]) {
      for (const [i, d] of drawn(s.id, size).entries()) {
        const at = `${s.id}, step ${i}, ${size.w} x ${size.h}`;
        expect(d.wrongs, at).toEqual([]);
        for (const l of d.labels) {
          expect(l.free, `${at}: "${l.text}" has a place`).toBe(true);
          expect(l.x >= 0 && l.y >= 0 && l.x + l.w <= size.w + 1 && l.y + l.h <= size.h + 1, `${at}: "${l.text}" is in the picture`).toBe(true);
          for (const o of d.labels) if (o !== l) expect(l.x + l.w > o.x && o.x + o.w > l.x && l.y + l.h > o.y && o.y + o.h > l.y, `${at}: "${l.text}" on "${o.text}"`).toBe(false);
        }
      }
    }
  });
  it.each(SCENES.map((s) => [s.id, s] as const))("%s can be drawn at every moment on the way from one step to the next", (_, s) => {
    const states = sceneEngine.statesOf(s.scene);
    for (let i = 1; i < states.length; i++) for (const t of [0.2, 0.5, 0.8]) {
      expect(sceneEngine.drawState(sceneEngine.between(states[i - 1], states[i], t), states, SIZE, sceneEngine.guess, s.lang).wrongs, `${s.id} on the way to step ${i}`).toEqual([]);
    }
  });
  it.each(SCENES.map((s) => [s.id, s] as const))("%s makes a slide that holds, and later prompts can read it", (_, s) => {
    const slide = checkSlide(slideOf(s).replace("</section>", "<!-- summary: A drawing. -->\n</section>"), { title: s.title, template: "concept_diagram" });
    expect(slide.issues).toEqual([]);
    const text = textBlocks(slide.html).join("\n");
    expect(text).toContain(s.scene.title);
    for (const step of s.scene.steps as { name: string }[]) expect(text).toContain(step.name);
    expect(text).not.toMatch(/\{\w|"draw"|undefined|NaN/);
  });
});

describe("light", () => {
  it("bends toward the normal in water, by Snell's law, and goes on to the other side", () => {
    for (const d of drawn("light-water")) {
      const [into, inside] = [line(d, "ray.in"), line(d, "ray.inside")];
      expect(far(into.b, inside.a)).toBeLessThan(0.01);
      near(Math.sin(angle(into.d, DOWN) * RAD), 1.33 * Math.sin(angle(inside.d, DOWN) * RAD), 1e-6);
      expect(into.d[1]).toBeGreaterThan(0);
      expect(inside.d[1]).toBeGreaterThan(0);
      if (into.d[0] > 1) { expect(inside.d[0]).toBeGreaterThan(0); expect(angle(inside.d, DOWN)).toBeLessThan(angle(into.d, DOWN)); }
    }
  });
  it("bends away from the normal on its way out, and past 48.75 degrees nothing gets out", () => {
    const [, steep, limit, past] = drawn("total-reflection");
    for (const d of [steep, limit]) {
      near(1.33 * Math.sin(angle(line(d, "lamp.in").d, UP) * RAD), Math.sin(angle(line(d, "lamp.out").d, UP) * RAD), 1e-6);
      expect(line(d, "lamp.out").d[1]).toBeLessThan(0);
    }
    near(angle(line(limit, "lamp.in").d, UP), 47, 1e-6);
    expect(past.parts.has("lamp.out")).toBe(false);
    near(angle(line(past, "lamp.reflected").d, DOWN), 60, 1e-6);
    expect(past.facts.lamp.critical).toBe("49°");
    near(Math.asin(1 / 1.33) / RAD, 48.75, 0.01);
  });
  it("leaves a mirror at the angle it came with, on the other side of the normal", () => {
    for (const d of drawn("mirror")) {
      const [into, out] = [line(d, "strahl.in").d, line(d, "strahl.reflected").d];
      near(angle(into, DOWN), angle(out, UP), 1e-6);
      expect(out[1]).toBeLessThan(0);
      expect(into[0] * out[0]).toBeGreaterThanOrEqual(0);
    }
  });
  it("fans out in a prism with red bent the least and violet the most, each by its own index", () => {
    const [d] = drawn("prism");
    const into = line(d, "sun.in").d;
    const waves = { red: 0.7, orange: 0.62, yellow: 0.58, green: 0.53, blue: 0.47, indigo: 0.43, violet: 0.4 };
    // Cauchy's formula, from the two spectral lines that the Abbe number is measured with. Five times as strong, as the slide says.
    const per = (0.52 / 56) * 5 / (1 / 0.4861 ** 2 - 1 / 0.6563 ** 2);
    let before = 0;
    Object.entries(waves).forEach(([colour, wave]) => {
      const n = 1.52 + per * (1 / wave ** 2 - 1 / 0.589 ** 2);
      const first = 48 * RAD;
      const deviation = (first + Math.asin(n * Math.sin(60 * RAD - Math.asin(Math.sin(first) / n)))) / RAD - 60;
      const ray = own(d, "sun.out").find((s) => s.cls.includes(colour))!.points!;
      const drawnAs = angle(into, sub(ray.at(-1)!, ray[0]));
      near(drawnAs, deviation, 0.05);
      expect(drawnAs).toBeGreaterThan(before);
      expect(ray.at(-1)![1]).toBeGreaterThan(ray[0][1]); // toward the thick end
      before = drawnAs;
    });
  });
  it("comes back from a raindrop at 42 degrees, and never at more", () => {
    const n = 1.333;
    const back = (h: number) => (4 * Math.asin(h / n) - 2 * Math.asin(h)) / RAD;
    drawn("raindrop").forEach((d, i) => {
      const h = [0.86, 0.3, 0.86, 0.98][i];
      const out = line(d, "sun.out").d;
      near(angle(out, [-1, 0]), back(h), 0.01);
      expect(out[1]).toBeGreaterThan(0);
      const { c, r } = circles(d, "body")[0];
      near(far(line(d, "sun.inside").b, c!), r!, 0.01);
    });
    near(back(0.86), 42, 0.2);
    for (let h = 0; h < 1; h += 0.01) expect(back(h)).toBeLessThan(42.2);
  });
  it("meets behind a lens where 1/f = 1/a + 1/b says, and the image is as tall as that makes it", () => {
    for (const [i, d] of drawn("lens").entries()) {
      const at = [30, 30, 20, 14, 6][i];
      const lens = middle(polygons(d, "lens")[0]);
      const [object, image] = [line(d, "object"), line(d, "image")];
      const focus = circles(d, "focus").map((s) => s.c![0] - lens[0]).filter((x) => x > 0).sort((a, b) => a - b)[0];
      const [a, b] = [lens[0] - object.a[0], image.a[0] - lens[0]];
      near(a / focus, at / 10, 0.01);
      near(1 / a + 1 / b, 1 / focus, 1e-5);
      near(image.d[1] / object.d[1], -b / a, 0.01);
      for (const k of ["flat", "middle", "focus"]) {
        // Every ray, after the lens, runs through the tip of the image, or comes straight from it.
        const after = line(d, `rays.${k}`, 1);
        const toTip = sub(image.b, after.a);
        near((after.d[0] * toTip[1] - after.d[1] * toTip[0]) / after.long, 0, 0.5);
      }
      expect(b > 0, "a real image stands behind the lens").toBe(at > 10);
    }
  });
});

describe("bodies in the light of a sun", () => {
  it("lights the half of the moon that faces the sun, and shows us as much of it as we'd see", () => {
    drawn("moon").forEach((d, i) => {
      const on = [45, 0, 90, 180, 270][i];
      const [ball] = circles(d, "body");
      const centre = circles(d, "centre")[0].c!;
      near(((Math.atan2(centre[1] - ball.c![1], ball.c![0] - centre[0]) / RAD) + 360) % 360, on, 0.01);
      // The sun shines from the right, so night is on the left, wherever the moon is.
      expect(middle(polygons(d, "body")[0])[0]).toBeLessThan(ball.c![0] - ball.r! * 0.3);
      const seen = circles(d, "seen")[0];
      const lit = polygons(d, "seen")[0];
      near((lit ? area(lit) : 0) / (Math.PI * seen.r! ** 2), (1 - Math.cos(on * RAD)) / 2, 0.01);
      if (on === 45 || on === 90) expect(middle(lit)[0], "a growing moon is lit on the right").toBeGreaterThan(seen.c![0]);
      if (on === 270) expect(middle(lit)[0], "a shrinking one on the left").toBeLessThan(seen.c![0]);
    });
  });
  it("turns every day side of the earth to the sun, and leans the pole the same way all year", () => {
    const [d] = drawn("seasons");
    const sun = circles(d, "centre")[0].c!;
    const months = ["mark1", "mark2", "mark3", "mark4"].map((id) => {
      const [ball, , pole] = circles(d, id);
      near(angle(sub(middle(polygons(d, id)[0]), ball.c!), sub(ball.c!, sun)), 0, 0.5);
      near(far(pole.c!, ball.c!) / ball.r!, Math.sin(23.4 * RAD), 1e-3);
      return { lean: sub(pole.c!, ball.c!), toSun: sub(sun, ball.c!) };
    });
    for (const m of months) near(angle(m.lean, months[0].lean), 0, 0.01);
    months.forEach((m, i) => near(angle(m.lean, m.toSun), [0, 90, 180, 90][i], 0.01)); // June, September, December, March
    // June, September, December: counterclockwise from above the north pole.
    const [june, september] = months.map((m) => m.toSun);
    expect(june[0] * september[1] - june[1] * september[0]).toBeLessThan(0);
    expect(drawn("seasons").map((x) => x.facts.body.overhead)).toEqual(["23°\u00a0N", "23°\u00a0N", "0°", "23°\u00a0S"]);
  });
});

describe("forces and motion", () => {
  it("keeps a box on a ramp still: the arrows add up to nothing", () => {
    drawn("slope").forEach((d, i) => {
      const slope = [25, 25, 25, 25, 35][i];
      const weight = line(d, "weight").d;
      near(angle(weight, DOWN), 0, 1e-6);
      expect(d.facts.weight.size).toBe("49\u00a0N");
      const ramp = polygons(d, "surface")[0];
      near(angle(sub(ramp[2], ramp[0]), RIGHT), slope, 0.01);
      if (i < 3) return;
      const [normal, friction] = [line(d, "normal").d, line(d, "friction").d];
      near(weight[0] + normal[0] + friction[0], 0, 0.01);
      near(weight[1] + normal[1] + friction[1], 0, 0.01);
      near(angle(normal, sub(ramp[2], ramp[0])), 90, 0.01);
      near(angle(friction, sub(ramp[2], ramp[0])), 0, 0.01);
      near(Math.hypot(...friction) / Math.hypot(...weight), Math.sin(slope * RAD), 1e-6);
    });
    const split = drawn("slope")[2];
    const [along, into] = own(split, "split").filter((s) => s.arrow).map((s) => sub(s.points!.at(-1)!, s.points![0]));
    const weight = line(split, "weight").d;
    near(along[0] + into[0], weight[0], 0.01);
    near(along[1] + into[1], weight[1], 0.01);
  });
  it("leaves over from a push what friction doesn't take", () => {
    const d = drawn("pushing")[0];
    const per = Math.hypot(...line(d, "weight").d) / (20 * 9.8);
    near(Math.hypot(...line(d, "net").d) / per, 120 - 0.3 * 20 * 9.8, 0.1);
    expect(line(d, "friction").d[0]).toBeLessThan(0);
    expect(d.facts.net).toMatchObject({ size: "61.2\u00a0N", speedsUp: "3.06\u00a0m/s²" });
  });
  it("shares a load between the ropes that hold it, and the work stays the same", () => {
    drawn("pulley").slice(1).forEach((d, i) => {
      const n = [1, 2, 4][i];
      const rope = line(d, "rope").points;
      const load = polygons(d, "load")[0];
      const held = rope.slice(1).filter((p, k) => Math.abs(p[0] - rope[k][0]) < 1e-6 && Math.abs(p[1] - rope[k][1]) > 60).length;
      expect(held).toBe(n + 1); // and the end that is pulled
      near(parseFloat(d.facts.pull.size) * parseFloat(d.facts.pull.way), 240 * 1, 0.01);
      expect(Math.min(...rope.map((p) => p[1]))).toBeLessThan(load[0][1]);
    });
  });
  it("throws a ball along a parabola that is true in both directions, and its speed points along the path", () => {
    for (const [i, d] of drawn("throw").entries()) {
      const t = [0.6, 0.3, 1.1725, 2.1][i];
      const path = line(d, "path").points;
      const [start, end] = [path[0], path.at(-1)!];
      const range = (15 ** 2 * Math.sin(100 * RAD)) / 9.8;
      const k = (end[0] - start[0]) / range;
      for (const p of path) {
        const [x, y] = [(p[0] - start[0]) / k, (start[1] - p[1]) / k];
        near(y, x * Math.tan(50 * RAD) - (9.8 * x * x) / (2 * (15 * Math.cos(50 * RAD)) ** 2), 1e-3);
      }
      near((circles(d, "ball")[0].c![0] - start[0]) / k, 15 * Math.cos(50 * RAD) * t, 1e-3);
      const speed = own(d, "velocity").find((s) => s.arrow)!.points!;
      const up = 15 * Math.sin(50 * RAD) - 9.8 * t;
      near(angle(sub(speed[1], speed[0]), [15 * Math.cos(50 * RAD), -up]), 0, 0.01);
    }
    expect(drawn("throw")[3].facts.lands.range).toBe("22.6\u00a0m");
  });
});

describe("the number of an angle", () => {
  /** Other fonts are wider or taller, and then a number has less room beside its arc. Without the rule in pen.angle, 13 of these end up in another angle. */
  const other = (k: number, tall: number) => (text: string, cls: string, wide: number) => { const b = sceneEngine.guess(text, cls, wide); return { w: b.w * k, h: b.h * tall }; };
  it.each([0.9, 1, 1.1, 1.2, 1.3, 1.45].flatMap((k) => [0.9, 1.1, 1.25].map((tall) => [k, tall])))("stands between the sides of its own angle, with letters %s times as wide and %s times as tall", (k, tall) => {
    for (const [id, part, sides] of [
      ["light-water", "ray.angles", [["ray.in", UP], ["ray.inside", DOWN]]], ["total-reflection", "lamp.angles", [["lamp.in", DOWN], ["lamp.out", UP], ["lamp.reflected", DOWN]]],
      ["mirror", "strahl.angles", [["strahl.in", UP], ["strahl.reflected", UP]]],
    ] as [string, string, [string, P][]][]) for (const size of [SIZE, { w: 1070, h: 606 }, { w: 1111, h: 645 }]) {
      const s = scene(id);
      const states = sceneEngine.statesOf(s.scene);
      states.forEach((state, i) => {
        const d = sceneEngine.drawState(state, states, size, other(k, tall), s.lang);
        const corner = line(d, `${id === "mirror" ? "strahl" : id === "light-water" ? "ray" : "lamp"}.in`).b;
        const wedges = sides.filter(([ray]) => d.parts.has(ray)).map(([ray, normal]) => { const l = line(d, ray); return { normal, along: far(l.a, corner) < 1 ? l.d : sub(l.a, l.b) }; }).map((w) => ({ ...w, size: angle(w.normal, w.along) }));
        for (const l of sceneEngine.placeLabels(d).filter((l) => l.part === part)) {
          const to = [l.x + l.w / 2 - corner[0], l.y + l.h / 2 - corner[1]];
          const home = wedges.find((w) => angle(w.normal, to) < w.size && angle(w.along, to) < w.size);
          expect(home, `${id}, step ${i}: ${l.text} is in one of its angles`).toBeDefined();
          near(home!.size, parseFloat(l.text), 0.51);
        }
      });
    }
  });
});

/** From pixels back to the numbers on the axes, read off two marks. */
function axes(d: SceneDrawing) {
  const marks = d.labels.filter((l) => l.part === "axes" && /^[−\d.]+$/.test(l.text)).map((l) => ({ v: Number(l.text.replace("−", "-")), x: l.x + l.w / 2, y: l.y + l.h / 2, cls: l.cls }));
  const low = marks.reduce((n, m) => Math.max(n, m.y), 0);
  const flat = marks.filter((m) => low - m.y < 2).sort((a, b) => a.v - b.v);
  const tall = marks.filter((m) => low - m.y >= 2).sort((a, b) => a.v - b.v);
  const read = (a: number, b: number, va: number, vb: number) => (p: number) => va + ((p - a) / (b - a)) * (vb - va);
  const [x, y] = [read(flat[0].x, flat.at(-1)!.x, flat[0].v, flat.at(-1)!.v), read(tall[0].y, tall.at(-1)!.y, tall[0].v, tall.at(-1)!.v)];
  return (p: P) => [x(p[0]), y(p[1])];
}

describe("curves and data", () => {
  it("draws the curve, and lines with the slope they claim", () => {
    drawn("tangent").forEach((d, i) => {
      const to = axes(d);
      for (const p of line(d, "f").points) { const [x, y] = to(p); near(y, x * x / 4, 0.03); }
      const { a, b } = line(d, "secant");
      const [p, q] = [to(a), to(b)];
      const slope = [1.75, 1.75, 1.25, 1.05, 1][i];
      near((q[1] - p[1]) / (q[0] - p[0]), slope, 0.01);
      expect(d.facts.secant.slope).toBe(String(slope));
      near(p[1] + slope * (2 - p[0]), 1, 0.03); // through P
    });
  });
  it("fills the area it says, with rectangles and without", () => {
    const value = 9 * 4 - 4 ** 3 / 6;
    drawn("area-under").forEach((d, i) => {
      const to = axes(d);
      const found = polygons(d, "A");
      const n = [4, 4, 10, 40, 0][i];
      expect(found.length).toBe(n || 1);
      const sum = found.reduce((s, p) => s + area(p.map(to)), 0);
      near(sum, n ? Array.from({ length: n }, (_, k) => (9 - (k * 4 / n) ** 2 / 2) * 4 / n).reduce((a, b) => a + b) : value, 0.15);
      near(Number(d.facts.A.value), value, 0.05);
    });
  });
  it("finds the price where demand and supply cross", () => {
    drawn("market").forEach((d, i) => {
      const [x, y] = axes(d)(circles(d, "price")[0].c!);
      const wanted = [4.7, 4.7, 3.3, 3.3][i];
      near(x, (wanted - 0.5) / 0.07, 0.3);
      near(wanted - 0.04 * x, 0.5 + 0.03 * x, 0.03);
      near(y, 0.5 + 0.03 * x, 0.03);
    });
  });
  it("makes bars as tall as their numbers, from zero", () => {
    const [d] = drawn("footprint");
    const bars = (scene("footprint").scene.bars as { id: string; value: number }[]).map((b) => { const p = polygons(d, b.id)[0].map((q) => q[1]); return { ...b, tall: Math.max(...p) - Math.min(...p), foot: Math.max(...p) }; });
    for (const b of bars) { near(b.tall / bars[0].tall, b.value / bars[0].value, 1e-6); near(b.foot, bars[0].foot, 1e-6); }
  });
});

describe("geometry and numbers", () => {
  it("puts a square on each side, and the two small ones make the large one", () => {
    for (const d of drawn("pythagoras")) {
      const [t] = polygons(d, "triangle"); // A, B, C
      near(angle(sub(t[0], t[2]), sub(t[1], t[2])), 90, 1e-4);
      const [a, b, c] = ["a", "b", "c"].map((id) => area(polygons(d, id)[0]));
      near((a + b) / c, 1, 1e-6);
      near(a, far(t[0], t[2]) ** 2, 0.1);
      for (const id of ["a", "b", "c"]) expect(polygons(d, id)[0].filter((p) => t.some((q) => far(p, q) < 0.01)).length, "it stands on a side").toBe(2);
    }
    expect(drawn("pythagoras").map((d) => d.facts.c.area)).toEqual(["25\u00a0cm²", "25\u00a0cm²", "25\u00a0cm²", "29\u00a0cm²"]);
  });
  it("shows half the angle from the circle, wherever the point stands", () => {
    for (const d of drawn("inscribed")) {
      const at = (id: string) => circles(d, id)[0].c!;
      const [A, B, C, O] = ["A", "B", "C", "O"].map(at);
      near(angle(sub(A, O), sub(B, O)), 110, 0.01);
      near(angle(sub(A, C), sub(B, C)), 55, 0.01);
      near(far(O, C), circles(d, "circle")[0].r!, 0.01);
      expect([d.facts.middle.angle, d.facts.edge.angle]).toEqual(["110°", "55°"]);
    }
  });
  it("takes the same length of every bar for equal fractions", () => {
    const d = drawn("same-fraction").at(-1)!;
    for (const id of ["half", "quarters", "eighths"]) {
      const [whole, taken] = polygons(d, id);
      near(area(taken) / area(whole), 0.5, 1e-6);
      near(whole[0][0], polygons(d, "half")[0][0][0], 1e-6);
    }
  });
  it("jumps from number to number", () => {
    const states = drawn("negative");
    const d = states.at(-1)!;
    const marks = d.labels.filter((l) => l.part === "line" && /^[−\d]+$/.test(l.text)).map((l) => ({ v: Number(l.text.replace("−", "-")), x: l.x + l.w / 2 }));
    const x = (v: number) => marks.find((m) => m.v === v)!.x;
    near(line(d, "up").a[0], x(-4), 0.01);
    near(line(d, "up").b[0], x(3), 0.01);
    near(line(d, "down").b[0], x(-2), 0.01);
    near(circles(d, "now")[0].c![0], x(-2), 0.01);
    expect(marks.length).toBe(13);
  });
  it("cuts a product into areas that are as large as their numbers", () => {
    const [d] = drawn("times");
    const cells = { r1c1: 200, r1c2: 30, r2c1: 80, r2c2: 12 };
    const per = area(polygons(d, "r1c1")[0]) / 200;
    for (const [id, n] of Object.entries(cells)) { near(area(polygons(d, id)[0]) / per, n, 1e-6); expect(d.facts[id].value).toBe(String(n)); }
    expect(d.facts.whole.value).toBe(String(23 * 14));
  });
});

describe("matter", () => {
  it("bends water to 104.5 degrees and puts the free pairs on the other side", () => {
    const d = drawn("water").at(-1)!;
    const [O, H1, H2] = ["O.1", "H.1", "H.2"].map((id) => circles(d, id)[0].c!);
    near(angle(sub(H1, O), sub(H2, O)), 104.5, 1e-6);
    const pairs = circles(d, "pairs").map((s) => s.c!);
    expect(pairs.length).toBe(4);
    for (const p of pairs) expect(p[1]).toBeLessThan(O[1]);
    const charge = (text: string) => d.labels.filter((l) => l.text === text).map((l) => [l.x + l.w / 2, l.y + l.h / 2]);
    expect(charge("δ−").length).toBe(1);
    expect(far(charge("δ−")[0], O)).toBeLessThan(far(charge("δ−")[0], H1));
    expect(charge("δ+").length).toBe(2);
  });
  it("has as many atoms of each kind after a reaction as before it", () => {
    const [d] = drawn("burning");
    const arrow = d.shapes.find((s) => s.arrow && s.part === null)!.points![0][0];
    const count = (side: (x: number) => boolean) => { const n: Record<string, number> = {}; for (const s of d.shapes) { const el = /atom-(\w+)/.exec(s.cls)?.[1]; if (el && side(s.c![0])) n[el] = (n[el] ?? 0) + 1; } return n; };
    expect(count((x) => x < arrow)).toEqual({ C: 1, H: 4, O: 4 });
    expect(count((x) => x > arrow)).toEqual({ C: 1, H: 4, O: 4 });
  });
  it("fills the shells of sodium with 2, 8 and 1, and the ion has 2 and 8", () => {
    const shells = (d: SceneDrawing) => ["shell1", "shell2", "outer"].map((id) => circles(d, id).filter((s) => s.cls.startsWith("fl")).length).filter(Boolean);
    expect(shells(drawn("sodium")[0])).toEqual([2, 8, 1]);
    expect(shells(drawn("sodium")[3])).toEqual([2, 8]);
  });
  it("gives every lamp its share of the current", () => {
    const [, one, both, row] = drawn("lamps");
    expect([one.facts.a, one.facts.b, one.facts.battery.amps]).toEqual([{ volts: "6\u00a0V", amps: "0.5\u00a0A", watts: "3\u00a0W" }, { volts: "0\u00a0V", amps: "0\u00a0A", watts: "0\u00a0W" }, "0.5\u00a0A"]);
    expect([both.facts.a.volts, both.facts.b.volts, both.facts.battery.amps]).toEqual(["6\u00a0V", "6\u00a0V", "1\u00a0A"]);
    expect([row.facts.a.volts, row.facts.b.volts, row.facts.battery.amps]).toEqual(["3\u00a0V", "3\u00a0V", "0.25\u00a0A"]);
    const glow = (d: SceneDrawing, id: string) => Math.max(0, ...circles(d, id).filter((s) => s.cls === "glow").map((s) => s.r!));
    near(glow(one, "a"), glow(both, "a"), 1e-6);
    expect(glow(one, "b")).toBe(0);
    expect(glow(row, "a")).toBeGreaterThan(0);
  });
});

describe("layers, cells and cycles", () => {
  it("cuts the earth open to scale", () => {
    const [d] = drawn("earth");
    const r = Object.fromEntries(["inner", "outer", "mantle", "crust"].map((id) => [id, Math.max(...circles(d, id).filter((s) => s.cls.startsWith("fl")).map((s) => s.r!))]));
    near(r.inner / r.crust, 1220 / 6370, 1e-6);
    near(r.outer / r.crust, 3480 / 6370, 1e-6);
    near(r.mantle / r.crust, 6340 / 6370, 1e-6);
  });
  it("stacks the air to scale, with Everest inside the lowest layer", () => {
    const [d] = drawn("air");
    const high = (id: string) => { const y = polygons(d, id)[0].map((p) => p[1]); return [Math.min(...y), Math.max(...y)]; };
    const [tropo, strato] = [high("tropo"), high("strato")];
    near((tropo[1] - tropo[0]) / (strato[1] - strato[0]), 12 / 38, 1e-6);
    near(tropo[0], strato[1], 1e-6);
    near((tropo[1] - own(d, "everest")[0].points![0][1]) / (tropo[1] - tropo[0]), 8.8 / 12, 1e-6);
  });
  it("keeps the parts of a cell inside it and apart, and each name's line ends in its own part", () => {
    const [d] = drawn("cell");
    const parts = scene("cell").scene.parts as { id: string }[];
    const wall = polygons(d, "body")[0];
    const discs = parts.flatMap(({ id }) => own(d, id).filter((s) => s.closed || (s.c && !s.cls.startsWith("hd")) || (!s.closed && s.cls.includes("w3"))).map((s) => ({ id, box: sceneEngine.boxOf(s) })));
    const [cx, cy] = middle(wall);
    const rx = Math.max(...wall.map((p) => p[0])) - cx, ry = Math.max(...wall.map((p) => p[1])) - cy;
    for (const { id, box } of discs) for (const p of [[box.x, box.y + box.h / 2], [box.x + box.w, box.y + box.h / 2], [box.x + box.w / 2, box.y], [box.x + box.w / 2, box.y + box.h]]) {
      expect(((p[0] - cx) / rx) ** 2 + ((p[1] - cy) / ry) ** 2, `${id} is inside`).toBeLessThan(1);
    }
    const round = (id: string) => own(d, id).filter((s): s is SceneShape & { c: number[]; r: number } => !!s.c && s.cls.startsWith("fl"));
    const [nucleus] = round("nucleus"), [nucleolus] = round("nucleolus");
    expect(far(nucleus.c, nucleolus.c) + nucleolus.r).toBeLessThan(nucleus.r);
    for (const s of round("ribo")) expect(far(s.c, nucleus.c)).toBeGreaterThan(s.r + nucleus.r);
  });
  it("leads each stage of a cycle to the next one, clockwise", () => {
    const [d] = drawn("water-cycle");
    const ids = ["sea", "air", "cloud", "land"];
    const at = ids.map((id) => middle(polygons(d, id)[0]));
    ids.forEach((id, i) => {
      const { a, b } = line(d, `${id}.next`);
      const closest = (p: P) => at.map((q) => far(p, q)).reduce((best, x, k, all) => (x < all[best] ? k : best), 0);
      expect([closest(a), closest(b)]).toEqual([i, (i + 1) % 4]);
    });
    expect(at[1][0]).toBeGreaterThan(at[0][0]);
  });
});

/** One thing about a good scene changed. */
const but = (id: string, change: (s: Record<string, any>) => void) => { const s = structuredClone(scene(id).scene) as Record<string, any>; change(s); return checkScene(JSON.stringify(s)).join(" | "); }; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("a scene that can't be, or can't be read", () => {
  it.each<[string, string, RegExp]>([
    ["no JSON", checkScene('{"draw": "light", title: "x"}').join(), /isn't valid JSON.*double quotes/],
    ["no such scene", checkScene('{"draw": "volcano"}').join(), /"volcano".*light, lens/],
    ["a field nobody reads", but("light-water", (s) => (s.bend = 3)), /"bend" isn't something a light scene draws. It takes body, around/],
    ["a field inside a part", but("slope", (s) => (s.block.weight = 5)), /block has "weight".*takes name, mass/],
    ["a text for a number", but("light-water", (s) => (s.rays[0].angle = "steep")), /rays\[0\].angle is "steep". It has to be a number/],
    ["too few steps", but("moon", (s) => (s.steps.length = 1)), /has 1 "steps". Give it 3 to 6/],
    ["a step without its line", but("moon", (s) => (s.steps[1].line = "")), /Step 2 has no "line"/],
    ["a step that sets nothing there is", but("light-water", (s) => (s.steps[0].set = { beam: { angle: 3 } })), /Step 1 sets "beam".*ids are: ray/],
    ["a step about nothing there is", but("cell", (s) => (s.steps[0].on = ["lysosome"])), /Step 1: "on" names "lysosome".*nucleus/],
    ["a number that isn't worked out", but("throw", (s) => (s.steps[0].line = "It is {ball.colour}.")), /\{ball.colour\} isn't a number.*\{ball.high\}/],
    ["two parts with one id", but("cell", (s) => (s.parts[1].id = "nucleus")), /id "nucleus" is given twice/],
    ["a triangle that doesn't close", but("pythagoras", (s) => (s.triangle = { AB: 9, BC: 3, AC: 4 })), /don't close to a triangle/],
    ["a triangle with an angle that isn't so", but("pythagoras", (s) => (s.triangle = { AB: 5, BC: 4, AC: 3, C: 80 })), /angle at C is 90.0°, not 80°/],
    ["angles that aren't 180 together", but("pythagoras", (s) => (s.triangle = { A: 90, B: 60, C: 50, AB: 4 })), /add up to 180°.*200°/],
    ["forces that don't cancel out", but("slope", (s) => Object.assign(s, { split: null, forces: [{ is: "weight", size: 10 }, { is: "normal", size: 10 }], steps: s.steps.map(() => ({ name: "a", line: "b" })) })), /don't cancel out.*what is left over.*"still": false/],
    ["a reaction that loses atoms", but("burning", (s) => (s.to[1].n = 1)), /isn't balanced.*H: 4 before and 2 after.*O: 4 before and 3 after/],
    ["a formula that isn't the structure", but("water", (s) => (s.formula = "H2O2")), /is H₂O, not H2O2/],
    ["carbon with five bonds", but("water", (s) => { s.of = "CC(C)(C)(C)C"; }), /atom C has 5 bonds, and C makes 4/],
    ["no such element", but("sodium", (s) => (s.of = "So")), /"So" isn't an element/],
    ["a short circuit", but("lamps", (s) => { s.loop = [{ is: "switch", closed: true }]; s.steps.length = 0; s.steps.push(...Array(3).fill({ name: "a", line: "b" })); }), /short circuit/],
    ["a letter without a number", but("market", (s) => delete s.let), /letter "d".*"let": \{"d": 2\}/],
    ["a formula that breaks off", but("tangent", (s) => (s.curves[0].y = "x^2 + ")), /can't be read at "its end"/],
    ["curves that never meet", but("market", (s) => (s.curves[1].y = "9 + x")), /don't cross between x = 0 and 100|isn't in the picture/],
    ["a point outside the axes", but("tangent", (s) => (s.points[1].x = 40)), /outside the axes/],
    ["a fraction with the wrong name", but("same-fraction", (s) => (s.bars[0].name = "2/3")), /called 2\/3, but 1 of 2 parts are taken/],
    ["a mark off the number line", but("negative", (s) => (s.points[0].at = 9)), /is 9, outside the line, which goes from −6 to 6/],
    ["an image that isn't there", but("lens", (s) => { s.object.at = 10; s.steps = s.steps.map(() => ({ name: "a", line: "b" })); }), /infinitely far away/],
    ["light that doesn't get out", but("total-reflection", (s) => { s.rays[0].angle = 70; s.steps = s.steps.map(() => ({ name: "a", line: "b" })); }), /all of its light is reflected.*below 49°/],
    ["a moon in no place", but("moon", (s) => (s.body.at = "half")), /"half" isn't a place.*first quarter/],
    ["layers with some of the sizes", but("earth", (s) => delete s.layers[1].size), /Outer core.*Give every layer a size, or none/],
    ["wider colours, and nobody told", but("prism", (s) => delete s.spread.note), /5 times as wide as in nature/],
  ])("%s", (_, said, wanted) => {
    expect(said).toMatch(wanted);
    expect(said).not.toMatch(/undefined|NaN|TypeError|Cannot read/);
  });
  it("is found when the slide is checked, with the reason", () => {
    const html = slideOf(scene("burning")).replace('"n":2,"of":"O2"', '"n":1,"of":"O2"').replace("</section>", "<!-- summary: x -->\n</section>");
    const { issues } = checkSlide(html, { title: scene("burning").title, template: "concept_diagram" });
    expect(issues.map((i) => i.message).join()).toMatch(/In the scene: This reaction isn't balanced/);
  });
});

/** A scene from scratch, with three steps that change nothing. */
const plain = (parts: Record<string, unknown>) => ({ title: "t", steps: [1, 2, 3].map((n) => ({ name: `Step ${n}`, line: "x" })), draw: "", ...parts });
const said = (parts: Record<string, unknown>, lang?: string) => checkScene(JSON.stringify(plain(parts)), lang).join("\n");
/** The drawing of a scene that passes the check. */
const made = (parts: Record<string, unknown>, lang = "en") => { expect(said(parts, lang)).toBe(""); return sceneEngine.drawAll(plain(parts), SIZE, undefined, lang)[0]; };
/** With plain spaces: a number is held to its unit by one that doesn't break. */
const texts = (d: SceneDrawing) => d.labels.map((l) => l.text.replace(/\s/g, " "));
const facts = (d: SceneDrawing) => JSON.parse(JSON.stringify(d.facts).replace(/\s/g, " ")) as SceneDrawing["facts"];

describe("what an ordinary request brings", () => {
  const push = { draw: "forces", surface: "ground", block: { name: "Box", mass: 10 }, unit: "N", still: false, net: "Left over" };
  it("lets friction act against the pull, whichever way that goes, and says what is left over", () => {
    for (const toward of ["left", "right"]) {
      const d = made({ ...push, forces: [{ is: "weight" }, { is: "normal" }, { id: "pull", toward, size: 50, name: "Your pull" }, { is: "friction", mu: 0.3, name: "Friction" }] });
      expect(angle(line(d, "friction").d, line(d, "pull").d)).toBeCloseTo(180, 3);
      expect(facts(d).net).toEqual({ size: "20.6 N", speedsUp: "2.06 m/s²" });
      // Beside the pull, not on it: two arrows on one line look like one.
      expect(Math.abs(line(d, "net").a[1] - line(d, "pull").a[1])).toBeGreaterThan(20);
    }
  });
  it("draws as many sides as it was asked for, and the angle that was given at the corner it was given for", () => {
    const eight = made({ draw: "geometry", polygon: { sides: 8, side: 2 }, angles: ["HAB"], unit: "cm" });
    expect(polygons(eight, "polygon")[0]).toHaveLength(8);
    expect(texts(eight)).toContain("135°");
    const slanted = made({ draw: "geometry", parallelogram: { AB: 5, BC: 3, B: 120 }, angles: ["DAB", "ABC"] });
    const [a, b, c] = polygons(slanted, "parallelogram")[0];
    expect(angle(sub(a, b), sub(c, b))).toBeCloseTo(120, 3);
    expect(texts(slanted)).toEqual(expect.arrayContaining(["60°", "120°"]));
  });
  it("shows measured data by year without being given axes, each number in a place of its own", () => {
    const d = made({ draw: "plot", x: { name: "Year" }, y: { name: "Billions" }, data: [{ id: "d", points: [[1950, 2.5], [1990, 5.3], [2020, 7.8]], join: true }] });
    expect(circles(d, "d")).toHaveLength(3);
    expect(texts(d)).toEqual(expect.arrayContaining(["0", "1950", "2020"]));
    for (const [x, y] of circles(d, "d").map((s) => s.c!)) expect(x > 0 && x < SIZE.w && y > 0 && y < SIZE.h).toBe(true);
    // Large numbers get the room they need, and a scale that goes below 0 has its own at the foot.
    made({ draw: "plot", data: [{ points: [[1950, 2500000], [2020, 7800000]] }] });
    made({ draw: "plot", x: { from: 1, to: 12, every: 1, name: "Month" }, y: { from: -10, to: 30, name: "°C" }, data: [{ points: [[1, -5], [7, 25], [12, -3]], join: true }] });
    made({ draw: "plot", x: { from: 0, to: 5 }, y: { from: 100, to: 120 }, curves: [{ y: "100 + 3x" }] });
  });
  it("lets bars hang below 0 with their number under them", () => {
    const d = made({ draw: "bars", unit: "°C", bars: [{ id: "jan", name: "January", value: -5 }, { id: "jul", name: "July", value: 20 }] });
    const high = (id: string) => { const ys = polygons(d, id)[0].map((p) => p[1]); return Math.max(...ys) - Math.min(...ys); };
    near(high("jul") / high("jan"), 4, 0.01);
    expect(d.labels[texts(d).indexOf("−5 °C")].y).toBeGreaterThan(Math.max(...polygons(d, "jan")[0].map((p) => p[1])));
  });
  it("leaves a lamp dark when a closed switch lies beside it", () => {
    const d = made({ draw: "circuit", battery: { volts: 6 }, loop: [{ id: "a", is: "lamp", ohms: 10 }, { beside: [[{ id: "b", is: "lamp", ohms: 10 }], [{ id: "s", is: "switch", closed: true }]] }] });
    expect(facts(d)).toMatchObject({ a: { amps: "0.6 A" }, b: { amps: "0 A" }, s: { amps: "0.6 A" } });
  });
  it.each<[string, string, string?]>([
    ["NH3", "NH₃", "107°"], ["CO2", "CO₂", "180°"], ["COS", "COS", "180°"], ["HCN", "HCN", "180°"], ["C2H5OH", "C₂H₅OH"], ["C6H12O6", "C₆H₁₂O₆"], ["Fe2O3", "Fe₂O₃"],
    ["O=N[O-]", "NO₂⁻", "115.4°"], ["O=[N+]=O", "NO₂⁺", "180°"], ["c1cc[nH]c1", "C₄H₅N"], ["c1ccoc1", "C₄H₄O"], ["c1ccncc1", "C₅H₅N"], ["CC(=O)Oc1ccccc1C(=O)O", "C₉H₈O₄"],
  ])("calls %s by its formula, %s", (of, formula, wide) => {
    const { molecule } = made({ draw: "molecule", of }).facts;
    expect(molecule.formula).toBe(formula);
    expect(molecule.angle).toBe(wide);
  });
  it("has room for sugar in a reaction", () => {
    made({ draw: "reaction", from: [{ n: 6, of: "CO2" }, { n: 6, of: "H2O" }], to: [{ of: "C6H12O6" }, { n: 6, of: "O2" }] });
  });
  it("writes shares and very small numbers the way the language does", () => {
    const bars = { draw: "bars", bars: [{ id: "a", name: "A", value: 1 }, { id: "b", name: "B", value: 3 }] };
    expect(made(bars).facts.b.share).toBe("75%");
    expect(made(bars, "de").facts.b.share).toMatch(/^75\s%$/);
    expect(facts(made({ draw: "plot", x: { from: 0, to: 1 }, curves: [{ id: "f", y: "0.0000005 + 0x" }], points: [{ id: "P", on: "f", x: 1 }], y: { from: 0, to: 1 } })).P.y).toBe("5 × 10⁻⁷");
  });
});

/** How far the drawing reaches out of the picture, in pixels. */
const outside = (d: SceneDrawing) => Math.max(0, ...d.shapes.flatMap((s) => [...(s.points ?? []), ...(s.c ? [[s.c[0] - s.r!, s.c[1] - s.r!], [s.c[0] + s.r!, s.c[1] + s.r!]] : [])]).flatMap(([x, y]) => [-x, -y, x - d.w, y - d.h]));

describe("numbers of every size", () => {
  it.each([1, 5, 10, 25, 45, 60, 75])("keep the arrows on a slope of %d degrees in the picture", (slope) => {
    const d = made({ draw: "forces", surface: { slope, name: "Ramp" }, block: { name: "Box", mass: 10 }, unit: "N", split: { of: "weight", along: "Along", into: "Into" }, forces: [{ is: "weight", name: "Weight" }, { is: "normal", name: "Normal force" }, { is: "friction", name: "Friction" }] });
    expect(outside(d)).toBeLessThan(1);
    expect(angle(line(d, "weight").d, DOWN)).toBeCloseTo(0, 3);
  });
  it.each([[15, 45, 0], [10, 75, 0], [15, 0, 20], [40, 5, 0], [15, 90, 0]])("keep the speed of a throw at %d m/s and %d degrees from %d m in the picture until it lands", (speed, angle, from) => {
    for (const time of [0, 1, 99]) {
      const d = made({ draw: "path", speed, angle, from, time, velocity: { name: "Speed", across: "sideways", up: "up or down" } });
      expect(outside(d), `at ${time} s`).toBeLessThan(1);
    }
  });
  it.each([[5, 12], [7, 24], [9, 40]])("find a place for the number of each square on the sides %d and %d", (AC, BC) => {
    const d = made({ draw: "geometry", triangle: { AC, BC, C: 90 }, squares: ["AC", "BC", "AB"], unit: "cm" });
    expect(texts(d)).toEqual(expect.arrayContaining([AC * AC, BC * BC, AC * AC + BC * BC].map((n) => `${n.toLocaleString("en")} cm²`)));
    for (const l of d.labels) expect(l.lead === null || l.lead.length === 2, l.text).toBe(true);
  });
  it("leave the phases of the moon and the edge of the sun in the picture", () => {
    const marks = ["new", "waxing crescent", "first quarter", "waxing gibbous", "full", "waning gibbous", "last quarter", "waning crescent"].map((at) => ({ at, name: at }));
    for (const size of [SIZE, { w: 1110, h: 640 }, { w: 900, h: 700 }]) {
      const d = sceneEngine.drawAll(plain({ draw: "orbit", sun: { name: "Sunlight" }, centre: { name: "Earth" }, marks, seen: true }), size)[0];
      expect(outside(d), `${size.w} x ${size.h}`).toBeLessThan(1);
      expect(d.labels.filter((l) => !l.free).map((l) => l.text)).toEqual([]);
    }
  });
  it("count in quarters where the line does", () => {
    const d = made({ draw: "numberline", from: 0, to: 2, every: "1/4", points: [{ id: "p", at: "3/4", name: "3/4" }], jumps: [{ id: "j", from: "3/4", by: "1/2" }] });
    expect(texts(d)).toContain("+1/2");
    expect(facts(d)).toMatchObject({ j: { to: "5/4", by: "1/2" }, p: { at: "3/4" } });
  });
  it("either come back with a reason or draw something that is in the picture", () => {
    let seed = 7;
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pick = <T,>(from: T[]) => from[Math.floor(chance() * from.length)];
    const numbers = (x: unknown, out: { of: Record<string, unknown>; key: string }[] = []) => {
      if (x && typeof x === "object") for (const [key, v] of Object.entries(x)) if (typeof v === "number") out.push({ of: x as Record<string, unknown>, key }); else numbers(v, out);
      return out;
    };
    let drew = 0;
    for (let i = 0; i < 700; i++) {
      const s = SCENES[i % SCENES.length];
      const copy = structuredClone(s.scene);
      const all = numbers(copy);
      for (let k = 0; all.length && k < 2; k++) {
        const { of, key } = pick(all);
        const was = of[key] as number;
        of[key] = pick([0, -1, 0.001, 1e6, 1e8, 45, 90, 180, 360, -was, was * 2, was / 3, was * 10, was + 1]);
      }
      const text = JSON.stringify(copy);
      const start = performance.now();
      const answer = checkScene(text, s.lang).join("\n");
      expect(performance.now() - start, text).toBeLessThan(4000);
      expect(answer, text).not.toMatch(/NaN|undefined|Infinity|∞|not a function|Cannot read|not iterable/);
      if (answer) continue;
      drew++;
      for (const d of sceneEngine.drawAll(copy, SIZE, undefined, s.lang ?? "en")) {
        expect(outside(d), text).toBeLessThan(3);
        expect(texts(d).join(), text).not.toMatch(/NaN|undefined|Infinity|∞/);
        for (const l of d.labels) expect(l.lead === null || Array.isArray(l.lead), text).toBe(true);
      }
    }
    expect(drew).toBeGreaterThan(100);
  });
});

describe("a scene that would show something false", () => {
  const pool = { draw: "light", body: { shape: "pool", n: 1.33 } };
  const box = { draw: "forces", surface: "ground", block: { mass: 10 }, unit: "N" };
  const plot = { draw: "plot", x: { from: 0, to: 4 }, y: { from: 0, to: 16 }, curves: [{ id: "f", y: "x^2" }] };
  it.each<[string, Record<string, unknown>, RegExp]>([
    ["a ray from under the water, said wrong", { ...pool, rays: [{ angle: 120 }] }, /under 90 degrees.*"from": "body"/],
    ["an index there is not", { ...pool, body: { shape: "pool", n: 0.5 }, rays: [{ angle: 30 }] }, /body\.n is 0\.5/],
    ["a box that friction can't hold", { ...box, surface: { slope: 40 }, forces: [{ is: "weight" }, { is: "normal" }, { is: "friction", mu: 0.2 }] }, /holds with at most 15.*it slides.*"still": false/],
    ["kilograms that give kilonewtons", { ...box, unit: "kN", forces: [{ is: "weight" }, { is: "normal" }] }, /come out in N/],
    ["gravity in feet", { draw: "path", speed: 60, angle: 45, unit: "ft" }, /gravity is 9\.8 in metres/],
    ["a resistance below 0", { draw: "circuit", battery: { volts: 6 }, loop: [{ id: "a", is: "lamp", ohms: -10 }] }, /-10 ohms.*above 0/],
    ["a layer with less than nothing", { draw: "layers", layers: [{ name: "a", size: -3 }, { name: "b", size: 4 }] }, /size -3/],
    ["marks where none are drawn", { draw: "layers", shape: "ball", layers: [{ size: 3 }, { size: 4 }], marks: [{ at: 2, name: "Here" }] }, /"marks" stand beside a stack/],
    ["more things than can be drawn", { draw: "inside", body: { name: "Cell" }, parts: [{ name: "Chromosomes", many: 46, size: "tiny" }] }, /46 times.*between 1 and 24/],
    ["a polygon that says two things", { draw: "geometry", polygon: { corners: "ABCDE", sides: 6 } }, /"ABCDE" and 6 sides/],
    ["a length nobody gave", { draw: "geometry", triangle: { A: 90, B: 60, C: 30 }, lengths: ["AB"] }, /length AB needs a side of the triangle, and that isn't given/],
    ["an area past the end of the axis", { ...plot, areas: [{ under: "f", from: 0, to: 6 }] }, /from 0 to 6, and x from 0 to 4/],
    ["a tangent at a corner", { ...plot, x: { from: -3, to: 3 }, curves: [{ id: "f", y: "abs(x)" }], lines: [{ tangent: "f", x: 0 }] }, /no tangent at x = 0/],
    ["measured points outside the axes", { ...plot, data: [{ points: [[1, 1], [9, 9]] }] }, /outside the axes/],
    ["a letter that was drawn as some number", { draw: "area", across: [{ size: 5, name: "x" }, 3], down: [{ size: 5, name: "x" }, 2] }, /x times x.*"cells"/],
    ["charges out of nothing", { draw: "reaction", from: [{ of: "Na" }], to: [{ of: "[Na+]" }] }, /charges aren't balanced: 0 before and 1 after/],
    ["an angle paper can't show", { draw: "molecule", of: "CH4", angle: true }, /109\.5°, and on a flat drawing it can't be true/],
    ["an element that isn't one", { draw: "molecule", of: "[Zz]" }, /"Zz".*isn't an element/],
  ])("is sent back: %s", (_, parts, wanted) => {
    expect(said(parts)).toMatch(wanted);
    expect(said(parts)).not.toMatch(/undefined|NaN|TypeError|Cannot read/);
  });
});

describe("whatever a model writes", () => {
  const many = (n: number, f: (i: number) => unknown) => Array.from({ length: n }, (_, i) => f(i));
  it.each<[string, Record<string, unknown>]>([
    ["a billion rectangles", { draw: "plot", curves: [{ id: "f", y: "x" }], areas: [{ under: "f", blocks: 1e9 }] }],
    ["an ion that lost a hundred million electrons, a step later", { draw: "atom", of: "Na", steps: [1, 2, 3].map((n) => ({ name: "a", line: "b", set: { ion: n === 3 ? 1e8 : 0 } })) }],
    ["a load that goes down when it is lifted", { draw: "pulley", ropes: 2, lift: 0, steps: [1, 2, 3].map(() => ({ name: "a", line: "b", set: { lift: -1 } })) }],
    ["a billion parts", { draw: "inside", body: { name: "c" }, parts: [{ name: "a", many: 1e9, size: "tiny" }] }],
    ["a hundred kinds of parts", { draw: "inside", body: { name: "c" }, parts: many(100, (i) => ({ name: `p${i}`, many: 24, size: "tiny" })) }],
    ["five hundred names", { draw: "orbit", marks: many(500, (i) => ({ at: i, name: `m${i}` })) }],
    ["a molecule of twenty thousand atoms", { draw: "molecule", of: "C".repeat(20000) }],
    ["a billion molecules", { draw: "reaction", from: [{ n: 1e9, of: "H2" }], to: [{ n: 1e9, of: "H2" }] }],
    ["a billion corners", { draw: "geometry", polygon: { sides: 1e9 } }],
    ["ten thousand cells", { draw: "area", across: many(100, () => 1), down: many(100, () => 1) }],
    ["twenty thousand brackets", { draw: "plot", curves: [{ y: "(".repeat(20000) }] }],
  ])("%s gets an answer, and soon", (_, parts) => {
    const start = performance.now();
    expect(said(parts)).not.toBe("");
    expect(performance.now() - start).toBeLessThan(5000);
  });
  it("finds the way back from a moon that went round a million million times", () => {
    const start = performance.now();
    said({ draw: "orbit", body: { id: "moon", name: "Moon", at: 0 }, steps: [1e20, 0, 45].map((at) => ({ name: "a", line: "b", set: { moon: { at } } })) });
    expect(performance.now() - start).toBeLessThan(4000);
  });
  it("is only ever read as data", () => {
    const text = JSON.stringify(plain({ draw: "light", body: { shape: "pool", n: 1.33 }, rays: [{ id: "ray", angle: 30 }] })).replace('"line":"x"', '"line":"x","set":{"ray":{"__proto__":{"polluted":"yes"}}}');
    expect(text).toContain("__proto__");
    checkScene(text);
    sceneWords(text);
    expect(({} as { polluted?: string }).polluted).toBeUndefined();
    expect(said({ draw: "light", rays: [{ angle: 30 }], constructor: { a: 1 } })).toMatch(/"constructor" isn't something a light scene draws/);
    expect(checkScene('{"draw": "constructor"}').join()).toMatch(/It can be: light/);
  });
});

describe("what the model is told", () => {
  it("has an example that holds, and a line for every kind", () => {
    const example = /class="scene">\n([\s\S]*?)<\/script>/.exec(SCENES_MD)![1];
    expect(checkScene(example)).toEqual([]);
    for (const kind of Object.keys(sceneEngine.kinds)) expect(SCENES_MD).toContain(`\n- \`${kind}\``);
  });
  it("numbers every step in the language of the slide", () => {
    expect(sceneWords(JSON.stringify(scene("air").scene), "de").join("\n")).toContain("12 km");
    expect(sceneWords(JSON.stringify(scene("throw").scene), "de").join("\n")).toContain("22,6 m");
  });
  it("reads formulas the way they are written in maths", () => {
    const at = (f: string, x: number) => sceneEngine.formula(f)({ x });
    near(at("2x^2 - 3 sin(x)", 1.2), 2 * 1.44 - 3 * Math.sin(1.2), 1e-12);
    near(at("-x^2", 3), -9, 1e-12);
    near(at("1/(2x)", 4), 1 / 8, 1e-12);
    near(at("e^(-x/2) cos(2πx)", 0.7), Math.exp(-0.35) * Math.cos(1.4 * Math.PI), 1e-12);
    near(at("(x+1)(x-1)", 5), 24, 1e-12);
    near(at("2^-x", 2), 0.25, 1e-12);
    near(at("3·x²", 2), 12, 1e-12);
    near(at("sinx + 2pix", 2), Math.sin(2) + 4 * Math.PI, 1e-12);
    near(at("sin 2x", 0.7), Math.sin(1.4), 1e-12);
    near(at("2sin 3x + 1", 0.7), 2 * Math.sin(2.1) + 1, 1e-12);
    near(at("sin x cos x", 0.7), Math.sin(0.7) * Math.cos(0.7), 1e-12);
    near(at("sin^2 x + cos^2(x)", 0.7), 1, 1e-12);
    near(at("sin 2πx", 0.3), Math.sin(0.6 * Math.PI), 1e-12);
    near(at("sqrt(x)^2", 5), 5, 1e-12);
  });
});
