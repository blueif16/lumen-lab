// The scenes of physics, chemistry, astronomy and biology: see scene.js. Each kind takes what is there and how it relates, and
// works out the rest from the law that holds: Snell's for light, the balance of forces, Ohm's, the filling of the shells.
(() => {
  "use strict";
  const { kinds, g, clamp, list, isObject, wrong } = globalThis.slideScene;
  const { RAD, add, sub, dot, cross, len, unit, mix, way, at, far } = g;

  const deg = (pen, x) => `${pen.n(x, Math.abs(x) < 10 ? 2 : Math.abs(x - Math.round(x)) < 0.05 || Math.abs(x) >= 100 ? 3 : 2)}°`;
  const maxOf = (all, read) => Math.max(...all.map(read).filter(Number.isFinite));
  /** A rectangle as the points of a path. */
  const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  /** The same around a middle, turned by so many degrees. */
  const slab = (c, w, h, turn = 0) => {
    const [u, v] = [way(turn), way(turn + 90)];
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => add(add(c, u, (i * w) / 2), v, (j * h) / 2));
  };

  /* ---------- light ---------- */

  /** Seven colours of daylight and their wavelengths in µm. */
  const SPECTRUM = [["red", 0.7], ["orange", 0.62], ["yellow", 0.58], ["green", 0.53], ["blue", 0.47], ["indigo", 0.43], ["violet", 0.4]];
  /** Cauchy's formula through the index for yellow light (589 nm), with an Abbe number of 56, about that of water and window glass. */
  const indexFor = (n, wave, times = 1) => n + times * ((n - 1) / 56 / 1.912) * (1 / wave ** 2 - 1 / 0.589 ** 2);

  /** Snell's law with vectors. k: the index it comes from, divided by the one it goes into. null: all of it is reflected. */
  function refract(d, normal, k) {
    const c = -dot(normal, d);
    const s2 = k * k * (1 - c * c);
    return s2 > 1 ? null : add([d[0] * k, d[1] * k], normal, k * c - Math.sqrt(1 - s2));
  }
  const reflect = (d, normal) => add(d, normal, -2 * dot(d, normal));

  /** The outline of the thing in the way, and where a ray first meets it. */
  function optics(pen, body) {
    const { w, h } = pen;
    switch (body.shape ?? "pool") {
      case "pool": return { flat: true, walls: [[[-w, h * 0.46], [2 * w, h * 0.46]]], outline: rect(14, h * 0.46, w - 28, h * 0.54 - 14), hit: () => [w / 2, h * 0.46] };
      case "mirror": return { flat: true, mirror: true, walls: [[[-w, h * 0.78], [2 * w, h * 0.78]]], hit: () => [w / 2, h * 0.78] };
      case "slab": {
        const [y0, y1] = [h * 0.33, h * 0.67];
        return { flat: true, walls: [[[-w, y0], [2 * w, y0]], [[-w, y1], [2 * w, y1]]], outline: rect(14, y0, w - 28, y1 - y0), hit: () => [w * 0.42, y0] };
      }
      case "fibre": {
        const [x0, y0, x1, y1] = [w * 0.17, h * 0.38, w * 0.86, h * 0.62];
        const o = rect(x0, y0, x1 - x0, y1 - y0);
        return { walls: o.map((p, i) => [p, o[(i + 1) % 4]]), outline: o, hit: () => [x0, (y0 + y1) / 2], face: 180 };
      }
      case "prism": {
        const apex = body.apex ?? 60;
        if (!(apex >= 20 && apex <= 100)) wrong(`body.apex is ${apex}: the angle at the top of the prism, from 20 to 100 degrees.`);
        const tall = Math.min(h * 0.72, (w * 0.27) / Math.tan((apex / 2) * RAD));
        const half = tall * Math.tan((apex / 2) * RAD);
        const [top, left, right] = [[w / 2, (h - tall) / 2], [w / 2 - half, (h + tall) / 2], [w / 2 + half, (h + tall) / 2]];
        return { walls: [[left, top], [top, right], [right, left]], outline: [left, top, right], hit: () => mix(left, top, 0.5), face: 180 - apex / 2 };
      }
      case "drop": {
        const r = Math.min(h * 0.37, w * 0.27);
        const c = [w * 0.53, h * 0.5];
        return { round: { c, r }, hit: (ray) => { const y = clamp(ray.height ?? 0.86, -0.99, 0.99); return [c[0] - r * Math.sqrt(1 - y * y), c[1] - r * y]; } };
      }
      default: return wrong(`body.shape is "${body.shape}". It can be pool, slab, prism, drop, mirror or fibre.`);
    }
  }

  /** Follows one ray through it: every stretch with its name, and every meeting with a surface. */
  function follow(pen, ray, thing, n1, n2) {
    const edge = [14, 14, pen.w - 14, pen.h - 14];
    const start = thing.hit(ray);
    const angle = ray.angle ?? 0;
    let inside = ray.from === "body";
    let d = thing.round ? [1, 0]
      : thing.flat ? [Math.sin(angle * RAD), (inside ? -1 : 1) * Math.cos(angle * RAD)]
        : way(thing.face === 180 ? -angle : angle - (180 - thing.face));
    let p = g.toEdge(start, [-d[0], -d[1]], edge);
    if (far(p, start) > pen.h * 0.62) p = add(start, d, -pen.h * 0.62);
    const legs = [], meets = [];
    let name = "in";
    let bounces = thing.mirror ? 0 : ray.bounces ?? (thing.round ? 1 : 0);
    for (let turn = 0; turn < 24; turn++) {
      let hit = null;
      if (thing.round) {
        const m = sub(p, thing.round.c);
        const [b, c] = [dot(m, d), dot(m, m) - thing.round.r ** 2];
        const q = b * b - c;
        const t = q < 0 ? null : [-b - Math.sqrt(q), -b + Math.sqrt(q)].find((x) => x > 0.5);
        if (t) hit = { t, normal: unit(sub(add(p, d, t), thing.round.c)) };
      } else for (const [a, b] of thing.walls) {
        const along = sub(b, a);
        const k = cross(d, along);
        if (Math.abs(k) < 1e-9) continue;
        const [t, s] = [cross(sub(a, p), along) / k, cross(sub(a, p), d) / k];
        if (t > 0.5 && s >= 0 && s <= 1 && (!hit || t < hit.t)) hit = { t, normal: unit([-along[1], along[0]]) };
      }
      const q = hit && add(p, d, hit.t);
      if (!hit || q[0] < edge[0] || q[1] < edge[1] || q[0] > edge[2] || q[1] > edge[3]) {
        const end = g.toEdge(p, d, edge);
        legs.push({ name, a: p, b: far(p, end) > pen.h * 0.7 ? add(p, d, pen.h * 0.7) : end, d, last: true, inside });
        break;
      }
      const normal = dot(hit.normal, d) > 0 ? [-hit.normal[0], -hit.normal[1]] : hit.normal;
      legs.push({ name, a: p, b: q, d, inside });
      const into = Math.acos(clamp(-dot(normal, d), -1, 1)) / RAD;
      const through = thing.mirror ? null : refract(d, normal, inside ? n2 / n1 : n1 / n2);
      const meet = { p: q, normal, d, angle: into, inside };
      meets.push(meet);
      const stays = !through || (inside && bounces > 0);
      if (stays) {
        if (inside && through) bounces--;
        d = reflect(d, normal);
        Object.assign(meet, { out: d, turned: into, what: "bounce", total: !through && !thing.mirror });
        name = inside && ray.from !== "body" ? "back" : "reflected";
      } else {
        d = through;
        meet.turned = Math.acos(clamp(-dot(normal, d), -1, 1)) / RAD;
        Object.assign(meet, { out: d, what: inside ? "leaves" : "enters", reflected: reflect(meet.d, normal) });
        inside = !inside;
        name = inside ? "inside" : "out";
      }
      p = q;
    }
    return { legs, meets };
  }

  kinds.light = {
    draw(pen, s) {
      const { w, h } = pen;
      const body = s.body ?? {};
      const [n1, n2] = [s.around?.n ?? 1, body.n ?? 1.5];
      for (const [n, what] of [[n1, "around.n"], [n2, "body.n"]]) if (!(n >= 1 && n <= 5)) wrong(`${what} is ${n}. An index of refraction is 1 for air and more for everything else: 1.33 for water, 1.5 for glass, 2.4 for diamond.`);
      const thing = optics(pen, body);
      for (const [i, ray] of list(s.rays).entries()) {
        const name = `The ray "${ray.id ?? i + 1}"`;
        if (thing.round && ray.angle !== undefined) wrong(`${name} has an angle, and on a drop a ray is given by its height, from -1 to 1. The angles follow from that.`);
        if (!thing.round && ray.height !== undefined) wrong(`${name} has a height, which only a ray on a drop has. Give its angle from the normal.`);
        if (Math.abs(ray.angle ?? 0) >= 90) wrong(`${name} has the angle ${ray.angle}. It is measured from the normal, so it stays under 90 degrees. Light that comes from the other side has "from": "body".`);
      }
      const angles = s.angles ?? thing.flat;
      pen.in("around", () => pen.label(s.around?.name, { corners: [14, 8, w - 14, (thing.outline?.[0][1] ?? h * 0.4)], order: ["ne", "nw", "n"], cls: "quiet" }), { back: true });
      pen.in("body", () => {
        if (thing.mirror) {
          const y = h * 0.78;
          for (let x = 40; x < w - 20; x += 26) pen.line([[x, y + 4], [x - 16, y + 20]], "quiet w1", { ghost: true });
          pen.line([[14, y], [w - 14, y]], "ink w3");
          pen.label(body.name, { corners: [14, y + 20, w - 14, h], order: ["ne", "nw"] });
        } else if (thing.round) {
          pen.circle(thing.round.c, thing.round.r, "fl main tint");
          pen.label(body.name, { at: thing.round.c, r: thing.round.r, dir: [45, 315, 30, 330] });
        } else {
          pen.area(thing.outline, "main tint", { soft: thing.flat });
          if (thing.flat) for (const [a, b] of thing.walls) pen.line([[14, a[1]], [w - 14, b[1]]], "main w2");
          if (thing.flat) pen.label(body.name, { corners: [14, thing.outline[0][1], w - 14, thing.outline[2][1]], order: ["se", "sw", "ne", "nw"] });
          else pen.label(body.name, { at: mix(...(body.shape === "fibre" ? [thing.outline[3], thing.outline[2]] : [thing.outline[0], thing.outline[2]])), dir: [270, 250, 290] });
        }
      }, { back: true });

      const seenNormals = new Set();
      for (const [i, ray] of list(s.rays).entries()) {
        const id = ray.id ?? (i ? `ray${i + 1}` : "ray");
        const white = ray.colour === "white";
        const spread = white && isObject(s.spread) ? s.spread.times ?? 1 : 1;
        const beams = white ? SPECTRUM.map(([colour, wave]) => ({ colour, n: indexFor(n2, wave, spread) })) : [{ colour: ray.colour ?? "accent", n: n2 }];
        const main = follow(pen, ray, thing, n1, n2);
        const known = {};
        for (const m of main.meets) {
          known[m === main.meets[0] ? "in" : m.inside ? "back" : "again"] ??= deg(pen, m.angle);
          known[m.what === "enters" ? "inside" : m.what === "leaves" ? "out" : "reflected"] ??= deg(pen, m.turned);
        }
        const last = main.legs.at(-1);
        const turned = Math.acos(clamp(dot(main.legs[0].d, last.d), -1, 1)) / RAD;
        const [dense, thin] = [Math.max(n1, n2), Math.min(n1, n2)];
        pen.fact(id, { ...known, turn: deg(pen, turned > 90 && thing.round ? 180 - turned : turned), critical: deg(pen, Math.asin(thin / dense) / RAD) });

        const named = new Set();
        beams.forEach((beam, b) => {
          const { legs } = b || white ? follow(pen, ray, thing, n1, beam.n) : main;
          legs.forEach((leg, k) => {
            const isWhite = white && !k;
            if (isWhite && b) return;
            pen.in(`${id}.${leg.name}`, () => {
              if (isWhite) pen.line([leg.a, leg.b], "ink w4", { ghost: true });
              pen.line([leg.a, leg.b], isWhite ? "white w2" : `${beam.colour} ${white ? "w2" : "w3"}`, { arrow: leg.last && !white });
              // An arrowhead halfway says which way the light runs, on every stretch that is long enough.
              if (!leg.last && !white && far(leg.a, leg.b) > 90) pen.line([leg.a, mix(leg.a, leg.b, 0.56)], `${beam.colour} w3`, { arrow: true, ghost: true });
              if (!b && !named.has(leg.name)) pen.label(ray[leg.name], { along: [leg.a, leg.b] });
              named.add(leg.name);
            }, { kind: "arrow", of: ray });
          });
        });
        const first = main.meets[0];
        if (ray.reflected && first?.reflected && !named.has("reflected")) {
          const end = g.toEdge(first.p, first.reflected, [14, 14, w - 14, h - 14]);
          const to = far(first.p, end) > h * 0.5 ? add(first.p, first.reflected, h * 0.5) : end;
          pen.in(`${id}.reflected`, () => {
            pen.line([first.p, to], `${beams[0].colour} w2 dash`, { arrow: true });
            pen.label(ray.reflected === true ? "" : ray.reflected, { along: [first.p, to] });
          }, { kind: "arrow", of: ray });
          named.add("reflected");
          pen.fact(id, { reflected: deg(pen, first.angle) });
        }
        for (const leg of ["inside", "back", "out", "reflected"]) {
          if (typeof ray[leg] === "string" && !named.has(leg)) pen.absent(`${id}.${leg}`, first?.total
            ? `The ray "${id}" has the name "${ray[leg]}" for "${leg}", but at ${known.in} all of its light is reflected: it only gets out below ${deg(pen, Math.asin(thin / dense) / RAD)}. Make the angle smaller, or name "reflected".`
            : `The ray "${id}" has the name "${ray[leg]}" for "${leg}", but it has no such stretch here. It has: ${[...named].join(", ")}.`);
        }

        if (angles && !ray.hidden) for (const m of main.meets.slice(0, thing.flat ? 2 : 4)) {
          const spot = m.p.map(Math.round).join();
          // A narrow angle gets its number further out, where there is room between its sides.
          const wide = pen.size("88°", "small", 200).w / 2 + 6;
          const reach = (angle, least) => (angle < 1 ? least : clamp(wide / Math.tan((angle / 2) * RAD), least, 190));
          const inner = [58, 74]; // how far out an angle's number stands at least, before the surface and behind it
          const bounce = m.what === "bounce";
          // The normal goes on past the numbers beside it, so its name has a free end to stand at.
          const long = [bounce ? [m.angle, m.turned] : [m.angle], bounce ? [] : [m.turned]].map((angles, k) => Math.max(158, ...angles.map((a) => reach(a, inner[k]) + 74)));
          if (!seenNormals.has(spot)) pen.in("normal", () => {
            pen.line([add(m.p, m.normal, long[0]), add(m.p, m.normal, thing.mirror ? 0 : -long[1])], "quiet w1 dash");
            if (!seenNormals.size) {
              // At one end of its line or the other, whichever the rays leave free.
              const [out, up] = [add(m.p, m.normal, long[0]), g.deg(m.normal)];
              const back = thing.mirror ? [] : [[add(m.p, m.normal, -long[1]), up + 180]];
              pen.label(s.normal, { beside: [[out, up], ...back, [add(out, m.normal, -14), up - 90], [add(out, m.normal, -14), up + 90]], gap: 4, cls: "quiet small" });
            }
          }, { kind: "arrow", back: true });
          seenNormals.add(spot);
          pen.in(`${id}.angles`, () => {
            const corner = (u, v, least, size) => {
              let [a, b] = [g.deg(u), g.deg(v)];
              if (Math.abs(b - a) > 180) { if (a < b) a += 360; else b += 360; }
              if (Math.abs(b - a) < 1) return;
              const r = reach(Math.abs(b - a), least);
              pen.line(g.arc(m.p, r, a, b), "ink w1", { soft: true });
              pen.angle(deg(pen, size), m.p, r, a, b, { cls: "small" });
            };
            corner(m.normal, [-m.d[0], -m.d[1]], inner[0], m.angle);
            if (bounce) corner(m.normal, m.out, inner[0], m.turned);
            else corner([-m.normal[0], -m.normal[1]], m.out, inner[1], m.turned);
          }, { of: ray });
        }
        if (s.turn && last.name === "out") {
          // Between the way it came and the way it goes. A ray that turned back is measured against the way back to its source.
          const back = turned > 90;
          const from = main.legs[0].d.map((v) => (back ? -v : v));
          const met = g.meet(main.legs[0].a, main.legs[0].d, last.a, last.d);
          const x = !back && met && met[0] > 60 && met[0] < w - 60 && met[1] > 20 && met[1] < h - 20 ? met : last.a;
          pen.in(`${id}.turn`, () => {
            if (x === last.a) pen.line([x, add(x, from, h * 0.36)], "ink w1 dash");
            else { pen.line([main.legs[0].b, add(x, from, 150)], "ink w1 dash"); pen.line([last.a, x], "ink w1 dash"); }
            let [a, b] = [g.deg(from), g.deg(last.d)];
            if (Math.abs(b - a) > 180) { if (a < b) a += 360; else b += 360; }
            // A narrow angle gets its number further out, where there is room between its sides.
            const r = clamp(30 / Math.tan((Math.abs(b - a) / 2) * RAD), 64, h * 0.3);
            pen.line(g.arc(x, r, a, b), "ink w2");
            pen.angle(deg(pen, back ? 180 - turned : turned), x, r, a, b, { cls: "strong" });
          });
        }
      }
      if (isObject(s.spread) && s.spread.times > 1) {
        if (!s.spread.note) pen.wrong(`The colours are spread ${s.spread.times} times as wide as in nature. Say so in spread.note, in the slide's language.`);
        pen.in("note", () => pen.label(s.spread.note, { corners: [0, 0, w, h], order: ["se", "sw", "ne", "nw"], cls: "quiet small", wide: 320 }), { back: true });
      }
    },
  };

  /* ---------- a lens ---------- */

  /** The thin-lens equation, with distances from the lens: the object's and the image's, which is negative on the object's side. */
  const imageOf = (f, u) => (Math.abs(u - f) < 1e-6 * Math.abs(f) ? Infinity : (f * u) / (u - f));

  kinds.lens = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const [f, u, tall] = [s.f, s.object?.at, s.object?.height ?? 1];
      if (!f || !(u > 0)) wrong("A lens needs f, its focal length (negative for one that spreads light), and object.at, a distance above 0.");
      if (!(tall > 0)) wrong(`object.height is ${tall}. It is how tall the object stands, so it has to be above 0.`);
      const cap = 4.2 * Math.abs(f);
      const image = (x) => imageOf(x.f, x.object.at);
      const left = maxOf(all, (x) => Math.max(x.object.at, 2 * Math.abs(x.f), image(x) < 0 ? Math.min(-image(x), cap) : 0)) * 1.12;
      const right = maxOf(all, (x) => Math.max(2.1 * Math.abs(x.f), image(x) > 0 ? Math.min(image(x), cap) : 0)) * 1.12;
      const sx = (w - 40) / (left + right);
      const up = maxOf(all, (x) => { const v = image(x); return Math.max(1, Math.abs(v) <= cap ? Math.abs(v / x.object.at) : 1) * (x.object.height ?? 1); });
      const sy = Math.min((h * 0.4) / up, (h * 0.24) / maxOf(all, (x) => x.object.height ?? 1));
      const to = (x, y) => [20 + (left + x) * sx, h / 2 - y * sy];
      const v = imageOf(f, u);
      const big = -v / u;
      const isThere = Math.abs(v) <= cap;
      const unitOf = s.unit ? ` ${s.unit}` : "";

      pen.in("axis", () => pen.line([to(-left, 0), to(right, 0)], "quiet w1"), { back: true });
      pen.in("lens", () => {
        const half = h * 0.44;
        const bulge = clamp(sx * Math.abs(f) * 0.12, 12, 26);
        const x0 = to(0, 0)[0];
        const side = (k) => Array.from({ length: 25 }, (_, i) => { const t = -1 + i / 12; return [x0 + k * (f > 0 ? bulge * (1 - t * t) : 6 + bulge * t * t), h / 2 + t * half]; });
        pen.area([...side(-1), ...side(1).reverse()], "main tint", { soft: true });
        pen.line([[x0, h / 2 - half], [x0, h / 2 + half]], "main w1 dash");
        pen.label(s.name, { at: [x0, h / 2 + half], dir: [0, 180], gap: 26 });
      }, { back: true });
      pen.in("focus", () => {
        for (const [k, name] of [[-1, "F"], [1, "F"], [-2, "2F"], [2, "2F"]]) {
          const p = to(k * Math.abs(f), 0);
          pen.dot(p, "ink", 4);
          pen.label(name, { at: p, dir: [270, 90, 300, 240], gap: 6, cls: "small quiet", lead: false });
        }
      }, { back: true });
      const top = to(-u, tall);
      pen.in("object", () => {
        pen.line([to(-u, 0), top], "main w3", { arrow: true });
        pen.label(s.object.name, { at: top, dir: [90, 135], gap: 8 });
      }, { of: s.object });
      pen.fact("lens", { f: `${pen.n(Math.abs(f))}${unitOf}` });
      pen.fact("object", { at: `${pen.n(u)}${unitOf}`, height: `${pen.n(tall)}${unitOf}` });
      pen.fact("image", { at: Number.isFinite(v) ? `${pen.n(Math.abs(v))}${unitOf}` : "∞", height: Number.isFinite(v) ? `${pen.n(Math.abs(big) * tall)}${unitOf}` : "∞", times: Number.isFinite(v) ? pen.n(Math.abs(big)) : "∞" });

      const names = list(s.rays?.names);
      // Through the lens parallel to the axis, through its middle, and through the focus. All meet where the image is.
      [["flat", tall], ["middle", 0], ["focus", big * tall]].forEach(([id, y], i) => {
        if (!Number.isFinite(y) || Math.abs(y) * sy > h * 0.44) return;
        const slope = Number.isFinite(v) ? (big * tall - y) / v : -tall / u;
        pen.in(`rays.${id}`, () => {
          const [a, b] = [to(-u, tall), to(0, y)];
          pen.line([a, b], "accent w2");
          pen.line([a, mix(a, b, 0.55)], "accent w2", { arrow: true, ghost: true });
          const end = g.toEdge(b, unit(sub(to(1, y + slope), b)), [8, 8, w - 8, h - 8]);
          pen.line([b, end], "accent w2", { arrow: true });
          // The eye takes light to come straight from somewhere: behind the lens, for an image that isn't really there.
          if (v < 0 && isThere) pen.line([b, to(v, big * tall)], "accent w1 dash");
          pen.label(names[i], { along: [a, b], cls: "small" });
        }, { kind: "arrow", of: s.rays });
      });
      if (isThere) pen.in("image", () => {
        pen.line([to(v, 0), to(v, big * tall)], `main w3${v < 0 ? " dash" : ""}`, { arrow: true });
        pen.label(s.image?.name, { at: to(v, big * tall), dir: big < 0 ? [270, 315] : [90, 135], gap: 8 });
      }, { of: s.image });
      else if (s.image?.name) pen.absent("image", `At ${pen.n(u)}${unitOf} from a lens with f = ${pen.n(f)}${unitOf} the image is ${Number.isFinite(v) ? "too far away to show" : "infinitely far away"}. Move the object, or leave out the image's name.`);
    },
  };

  /* ---------- a body that goes round another ---------- */

  const PHASES = { "new": 0, "waxing crescent": 45, "first quarter": 90, "waxing gibbous": 135, "full": 180, "waning gibbous": 225, "last quarter": 270, "third quarter": 270, "waning crescent": 315,
    // For a body with a tilt: the month its northern half has. In June its north pole leans toward the sun.
    june: 0, september: 90, december: 180, march: 270 };
  /** Where it is on its way round, in degrees counterclockwise (seen from above the north pole) from the side of the sun. */
  function placeOn(x) {
    if (typeof x !== "string") return x ?? 0;
    const name = x.toLowerCase().replace(/ moon$/, "").trim();
    if (!Object.hasOwn(PHASES, name)) wrong(`"${x}" isn't a place on the way round. Give degrees from 0 to 360, counterclockwise from the side of the light, or one of: ${Object.keys(PHASES).join(", ")}.`);
    return PHASES[name];
  }

  /** A ball lit from one side: the half that faces the light is day. toLight: degrees. */
  function ball(pen, c, r, toLight) {
    pen.circle(c, r, "fl day", { solid: true });
    pen.area([...g.arc(c, r, toLight + 90, toLight + 270)], "night");
    pen.circle(c, r, "ln ink w1");
  }

  /** What someone standing on the middle body sees: how much is lit, and on which side. Up is north. */
  function phase(pen, c, r, on, south) {
    const t = ((on % 360) + 360) % 360;
    const waxing = t <= 180;
    const k = Math.cos(t * RAD);
    const side = (waxing ? 1 : -1) * (south ? -1 : 1);
    pen.circle(c, r, "fl night", { solid: true });
    const rim = g.arc([0, 0], r, -90, 90).map(([x, y]) => [c[0] + side * x, c[1] + y]);
    const line = g.arc([0, 0], r, 90, -90).map(([x, y]) => [c[0] + side * x * k, c[1] + y]);
    if (k < 0.9999) pen.area([...rim, ...line], "day");
    pen.circle(c, r, "ln ink w1");
  }

  kinds.orbit = {
    settle(states) {
      // It only ever goes forward: from 315 degrees to "new" is another 45, not back round.
      let before = null;
      for (const s of states) if (s.body) {
        let x = placeOn(s.body.at);
        if (before !== null && x < before - 1e-9) x += 360 * Math.ceil((before - 1e-9 - x) / 360);
        before = s.body.at = x;
      }
    },
    draw(pen, s) {
      const { w, h } = pen;
      const inner = !!s.centre?.shines;
      const right = s.light !== "left";
      const sunward = right ? 0 : 180;
      const marks = list(s.marks);
      const seen = s.seen !== undefined && s.seen !== false;
      const both = seen && marks.length > 0; // the phases stand outside, next to the moons
      const big = seen && !both;
      const room = big ? Math.min(w * 0.6, h * 1.1) : w;
      // Where the phases stand outside, they and their distance grow with the circle until a moon is 42 across.
      const [high, side] = both ? [Math.max((h / 2 - 14) / 1.555, h / 2 - 170), 150] : [h / 2 - (marks.length ? 78 : 62), 110];
      const r = Math.min(high, room / 2 - side);
      const sunRoom = inner ? 0 : 60;
      const c = [inner || w - room > 10 ? room / 2 : w / 2 + (right ? -sunRoom : sunRoom), h / 2];
      if (big && !right) c[0] = w - room / 2;
      const size = clamp(r * (inner ? 0.15 : 0.15), 16, 42);
      const spot = (on) => at(c, r, sunward + on);
      const toLight = (p, on) => (inner ? sunward + on + 180 : sunward);

      if (!inner) pen.in("sun", () => {
        // Far away and huge, so only its edge is in the picture and its light arrives in parallel.
        const x = right ? w : 0;
        const dir = right ? -1 : 1;
        const wide = big ? 0 : 1;
        if (wide) {
          // As high as the picture, and no wider than its edge: beside it stands the text.
          const R = (h * h) / 8 / 46 + 23;
          const half = Math.asin(h / 2 / R) / RAD;
          pen.area(g.arc([x - dir * (R - 46), h / 2], R, (right ? 180 : 0) - half, (right ? 180 : 0) + half, half / 20), "sun", { soft: true });
        }
        const from = wide ? x + dir * 62 : c[0] - dir * (r + size + 100);
        for (const k of [-0.66, 0, 0.66]) pen.line([[from, h / 2 + k * r], [from + dir * 74, h / 2 + k * r]], "sunlight w2", { arrow: true });
        pen.label(s.sun?.name, wide ? { at: [from + dir * 44, h / 2 + 0.33 * r], dir: [90], gap: 2 } : { at: [from + dir * 37, h / 2 + 0.66 * r], dir: [270, 90], gap: 8 }); // under its arrows: over them it runs into the name of the view
      }, { back: true });
      pen.in("way", () => {
        pen.circle(c, r, "ln quiet w1 dash", { soft: true });
        // Counterclockwise, as nearly everything in the solar system turns when it's seen from above the north pole.
        const a = sunward + 118;
        pen.line(g.arc(c, r, a - 5, a + 5), "quiet w2", { arrow: true, ghost: true });
      }, { back: true });
      pen.in("centre", () => {
        if (inner) pen.circle(c, size * 1.7, "fl sun", { solid: true });
        else ball(pen, c, size * 1.45, sunward);
        pen.label(s.centre?.name, { at: c, r: size * (inner ? 1.7 : 1.45), dir: [270, 90] });
      }, { back: true });

      // The axis keeps pointing the same way all year. Seen from above, the north pole is off the middle by that much.
      const pole = (p, rr) => { if (s.body?.tilt) pen.dot(add(p, way(sunward + 180), rr * Math.sin(s.body.tilt * RAD)), "accent", 6); };
      const planet = (id, x, on, rr, name, dirs) => {
        const p = spot(on);
        ball(pen, p, rr, toLight(p, on));
        pole(p, rr);
        if (s.body?.tilt) {
          const noon = Math.asin(Math.sin(s.body.tilt * RAD) * Math.cos(on * RAD)) / RAD; // where the sun stands straight overhead at noon
          pen.fact(id, { overhead: `${deg(pen, Math.abs(noon))}${Math.abs(noon) < 0.05 ? "" : noon > 0 ? " N" : " S"}` });
        }
        pen.label(name, { at: p, r: rr, dir: dirs });
      };
      marks.forEach((m, i) => {
        const on = placeOn(m.at);
        const id = m.id ?? `mark${i + 1}`;
        pen.in(id, () => {
          const out = sunward + on;
          if (both) phase(pen, at(c, r + size * 2.7, out), size, on, s.seen?.from === "south");
          const p = spot(on);
          ball(pen, p, size * 0.8, toLight(p, on));
          pole(p, size * 0.8);
          const far = both ? at(c, r + size * 2.7, out) : p;
          pen.label(m.name, { at: far, r: size + 7, dir: [out, out + 40, out - 40, out + 80, out - 80], wide: 190 });
          pen.fact(id, { lit: pen.percent(50 * (1 - Math.cos(on * RAD))) });
        }, { of: m });
      });
      if (s.body) {
        const on = placeOn(s.body.at);
        const id = "body";
        const p = spot(on);
        pen.in(id, () => {
          if (seen) pen.line([c, p], "accent w1 dash", { soft: true });
          planet(id, s.body, on, size, s.body.name, marks.length ? [sunward + on + 180, sunward + on + 140, sunward + on + 220] : [sunward + on, sunward + on + 45, sunward + on - 45]);
          if (marks.length) pen.circle(p, size + 6, "ln accent w2");
        }, { of: s.body });
        pen.fact(id, { at: deg(pen, on % 360), lit: pen.percent(50 * (1 - Math.cos(on * RAD))) });
        if (big) pen.in("seen", () => {
          const R = Math.min(h * 0.24, (w - room) * 0.34);
          const m = [right ? w - (w - room) / 2 : (w - room) / 2, h / 2];
          phase(pen, m, R, on, s.seen?.from === "south");
          pen.label(typeof s.seen === "string" ? s.seen : s.seen?.name, { at: m, r: R, dir: [90, 270], wide: 320 });
        });
      }
    },
  };

  /* ---------- forces ---------- */

  const TOWARD = { right: 0, up: 90, left: 180, down: 270 };

  /** Units of force and mass in which a weight worked out in newtons would be wrong. */
  const NOT_NEWTON = /^(kN|MN|mN|kg|g|t|kp|kgf|lb|lbs|lbf|oz|dyn)$/;

  /** Which way each force acts, and how large those are that weren't given. */
  function balance(pen, s, tilt) {
    const [uphill, off] = [way(tilt), way(tilt + 90)];
    const onSurface = s.surface !== "nothing" && s.surface !== "rope" && s.surface !== undefined;
    const still = s.still !== false;
    if (s.block?.mass !== undefined && !(s.block.mass > 0)) wrong(`block.mass is ${s.block.mass}. It is in kg, and above 0.`);
    if (s.block?.mass && NOT_NEWTON.test(s.unit ?? "")) wrong(`With a mass in kg the forces come out in N, and "unit" is "${s.unit}". Write "unit": "N", or leave the mass out and give the weight its size in ${s.unit}.`);
    const forces = list(s.forces).map((f, i) => {
      const id = f.id ?? f.is ?? `force${i + 1}`;
      const isKnown = (t) => { if (!Object.hasOwn(TOWARD, t) && t !== "uphill" && t !== "downhill") wrong(`The force "${id}" acts toward "${t}". It can be up, down, left, right, uphill or downhill, or give an angle.`); return t; };
      const dir = f.is === "weight" ? way(270) : f.is === "normal" ? off
        : f.angle !== undefined ? way(f.angle) : f.toward ? (isKnown(f.toward) === "uphill" ? uphill : f.toward === "downhill" ? way(tilt + 180) : way(TOWARD[f.toward]))
          : f.is === "friction" || f.is === "tension" ? (s.surface === "rope" ? way(90) : uphill) : wrong(`Nothing says which way the force "${id}" acts. Give it "is" (weight, normal, friction, tension), "toward" or "angle".`);
      const size = f.size ?? (f.is === "weight" && s.block?.mass ? s.block.mass * (s.g ?? 9.8) : undefined);
      return { ...f, id, dir, size, given: size !== undefined };
    });
    const total = (axis, of = forces) => of.reduce((n, f) => n + (f.size ?? 0) * dot(f.dir, axis), 0);
    const open = () => forces.filter((f) => f.size === undefined);
    if (!still) {
      const press = open().find((f) => f.is === "normal");
      if (press) press.size = Math.max(0, -total(off));
      for (const f of open()) if (f.is === "friction" && f.mu !== undefined) f.size = f.mu * (forces.find((x) => x.is === "normal")?.size ?? 0);
      if (open().length) wrong(`The size of "${open()[0].id}" is missing. It can only be worked out when nothing moves ("still": true), or for friction from "mu".`);
      // Friction works against the way it slides, and from rest it slides the way everything else pushes it.
      for (const f of forces) if (f.is === "friction" && f.toward === undefined && f.angle === undefined && s.surface !== "rope") {
        const push = total(uphill, forces.filter((x) => x !== f));
        const more = `If it's already sliding and slows down, say which way friction acts with "toward".`;
        if (Math.abs(push) < 1e-6) wrong(`Nothing pushes it along the surface, so "${f.id}" has no direction. ${more}`);
        if (f.size > Math.abs(push) * 1.0001) wrong(`Only ${pen.n(Math.abs(push))} push it along the surface, and friction would be ${pen.n(f.size)}, so from rest it doesn't move. Write "still": true and leave the size of friction out, or push harder. ${more}`);
        f.dir = uphill.map((x) => (push > 0 ? -x : x));
      }
    }
    const free = open();
    if (free.length > 2) wrong(`${free.length} forces have no size (${free.map((f) => f.id).join(", ")}). At most two can be worked out, so give the others a size.`);
    if (free.length === 2) {
      const [a, b] = free;
      const k = cross(a.dir, b.dir);
      if (Math.abs(k) < 1e-6) wrong(`"${a.id}" and "${b.id}" act along the same line, so their sizes can't be worked out one by one. Give one of them a size.`);
      const rest = [total([1, 0]), total([0, 1])];
      [a.size, b.size] = [-cross(rest, b.dir) / k, -cross(a.dir, rest) / k];
    } else if (free.length === 1) free[0].size = -(total([1, 0]) * free[0].dir[0] + total([0, 1]) * free[0].dir[1]);
    for (const f of free) if (f.size < -1e-6) {
      // Friction holds against whichever way it would slide.
      if (f.is === "friction") { f.dir = f.dir.map((x) => -x); f.size = -f.size; }
      else wrong(`To keep it still, "${f.id}" would have to act the other way round. Turn it, or change the other forces.`);
    }
    if (still) for (const f of forces) if (f.is === "friction" && f.mu !== undefined) {
      const most = f.mu * (forces.find((x) => x.is === "normal")?.size ?? 0);
      if (f.size > most * 1.001) wrong(`With mu = ${f.mu} friction holds with at most ${pen.n(most)}, and it takes ${pen.n(f.size)} to keep it still, so it slides. Write "still": false, or change mu, the slope or the forces.`);
    }
    const net = [total([1, 0]), total([0, 1])];
    const largest = Math.max(1e-9, ...forces.map((f) => f.size));
    const names = `${pen.n(len(net))}${s.unit ? ` ${s.unit}` : ""} at ${pen.n(g.deg(net))}°`;
    if (still && len(net) > largest * 0.02) wrong(`These forces don't cancel out: what is left over is ${names} (counterclockwise from the right), so it can't stay still. Leave out the size of one of them and it's worked out, or write "still": false.`);
    if (!still && onSurface && Math.abs(total(off)) > largest * 0.02) wrong(`Across the surface these forces don't cancel out, so it wouldn't stay on it. Leave out the size of the normal force and it's worked out, and don't pull up harder than its weight.`);
    return { forces, net, uphill, off };
  }
  const slopeOf = (s) => (isObject(s.surface) ? s.surface.slope ?? 0 : 0);

  kinds.forces = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const tilt = slopeOf(s);
      if (!(tilt >= 0 && tilt <= 75)) wrong(`surface.slope is ${tilt}. It goes from 0 to 75 degrees.`);
      const { forces, net, uphill, off } = balance(pen, s, tilt);
      const unitOf = s.unit ? ` ${s.unit}` : "";
      const most = Math.max(...all.map((x) => { const b = balance(pen, x, slopeOf(x)); return Math.max(len(b.net), ...b.forces.map((f) => f.size)); }));
      const long = h * 0.33 / (most || 1);
      const side = clamp(h * 0.17, 70, 112);
      let c = [w / 2, h * 0.5];
      // A gentle ramp stands higher, or the weight would reach out of the picture under it.
      const foot = (wide) => Math.min(h * 0.86, h - 48 - h * 0.33 + side / 2 + wide * 0.52 * Math.tan(tilt * RAD));

      if (isObject(s.surface) || s.surface === "ground") pen.in("surface", () => {
        if (tilt < 0.5) {
          const y = h * 0.64;
          pen.area(rect(w * 0.12, y, w * 0.76, 26), "quiet tint", { soft: true });
          pen.line([[w * 0.12, y], [w * 0.88, y]], "ink w2");
          c = [w / 2, y - side / 2];
        } else {
          const wide = Math.min(w * 0.72, (h * 0.6) / Math.tan(tilt * RAD));
          const x0 = (w - wide) / 2;
          const y0 = foot(wide);
          const top = [x0 + wide, y0 - wide * Math.tan(tilt * RAD)];
          pen.area([[x0, y0], [x0 + wide, y0], top], "quiet tint");
          pen.line([[x0, y0], top], "ink w2");
          pen.line([[x0, y0], [x0 + wide, y0]], "ink w1");
          const r = clamp(wide * 0.2, 54, 96);
          pen.line(g.arc([x0, y0], r, 0, tilt), "ink w1");
          // Between the sides of a gentle ramp there is no room for a number.
          if (tilt < 14) pen.label(deg(pen, tilt), { at: [x0, y0], dir: [180], gap: 10, cls: "small" });
          else pen.angle(deg(pen, tilt), [x0, y0], r, 0, tilt, { cls: "small" });
          c = add(mix([x0, y0], top, 0.52), off, side / 2);
        }
        const wide = Math.min(w * 0.72, (h * 0.6) / Math.tan(Math.max(tilt, 0.5) * RAD));
        if (tilt < 0.5) pen.label(s.surface.name, { spots: [[w * 0.8, h * 0.64 + 50], [w * 0.2, h * 0.64 + 50]] });
        else pen.label(s.surface.name, { spots: [0.8, 0.7, 0.88].map((k) => [(w - wide) / 2 + wide * k, foot(wide) - wide * k * Math.tan(tilt * RAD) * 0.36]) });
      }, { back: true });
      if (s.surface === "rope") pen.in("surface", () => {
        pen.line([[w / 2 - 90, 20], [w / 2 + 90, 20]], "ink w3");
        pen.line([[w / 2, 20], add(c, [0, -1], side / 2)], "ink w2");
      }, { back: true });

      pen.in("block", () => {
        pen.area(slab(c, side, side, tilt), "main tint", { soft: true });
        if (s.block?.name) {
          // Inside it if there is room beside the arrows, and otherwise at its corner.
          const u = way(tilt);
          pen.label(s.block.name, { at: add(add(c, u, -side / 2), off, side / 2), dir: [tilt + 135, tilt + 180], gap: 8 });
        }
      }, { back: true });
      pen.dot(c, "ink", 6);

      const split = isObject(s.split) ? s.split : s.split ? { of: s.split } : null;
      const arrow = (id, v, cls, name, size, opts = {}) => {
        const from = opts.from ?? c;
        const tip = add(from, v, long);
        if (far(from, tip) < 3) return;
        pen.line([from, tip], cls, { arrow: true });
        const value = s.unit && opts.value !== false ? `${pen.n(size)}${unitOf}` : "";
        if (name) pen.label([name, value].filter(Boolean).join("\n"), { at: tip, dir: [g.deg(v), g.deg(v) + 45, g.deg(v) - 45], gap: 8, wide: 230 });
      };
      for (const f of forces) {
        const v = [f.dir[0] * f.size, f.dir[1] * f.size];
        pen.fact(f.id, { size: `${pen.n(f.size)}${unitOf}`, along: `${pen.n(Math.abs(dot(v, uphill)))}${unitOf}`, into: `${pen.n(Math.abs(dot(v, off)))}${unitOf}` });
        pen.in(f.id, () => arrow(f.id, v, f.is === "weight" ? "main w3" : "accent w3", f.name, f.size), { kind: "arrow", of: f });
      }
      if (split) {
        const f = forces.find((x) => x.id === split.of);
        if (!f) wrong(`split.of is "${split.of}", and no force is called that. The forces are: ${forces.map((x) => x.id).join(", ")}.`);
        pen.in("split", () => {
          const v = [f.dir[0] * f.size, f.dir[1] * f.size];
          const [a, b] = [dot(v, uphill), dot(v, off)];
          const [pa, pb] = [[uphill[0] * a, uphill[1] * a], [off[0] * b, off[1] * b]];
          const tip = add(c, v, long);
          for (const p of [pa, pb]) pen.line([add(c, p, long), tip], "main w1 dash");
          arrow("split", pa, "main w2", split.along, Math.abs(a));
          arrow("split", pb, "main w2", split.into, Math.abs(b));
        }, { of: split });
      }
      pen.fact("net", { size: `${pen.n(len(net))}${unitOf}`, ...(s.block?.mass && { speedsUp: `${pen.n(len(net) / s.block.mass)} m/s²` }) });
      if (s.net && len(net) > most * 0.02) pen.in("net", () => {
        // On the same line as another force it would hide that one, so then it stands beside it.
        const hides = forces.some((f) => !f.hidden && f.size * long > 3 && dot(f.dir, unit(net)) > 0.99);
        const up = way(g.deg(net) + 90);
        const from = hides ? add(c, up[1] < 0 ? up : up.map((x) => -x), side / 2 + 20) : c;
        arrow("net", net, "ink w3", isObject(s.net) ? s.net.name : s.net, len(net), { from });
      }, { kind: "arrow", of: isObject(s.net) ? s.net : undefined });
    },
  };

  /* ---------- pulleys ---------- */

  kinds.pulley = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const n = Math.round(s.ropes ?? 1);
      if (!(n >= 1 && n <= 6)) wrong(`ropes is ${s.ropes}: how many ropes hold up the load, from 1 to 6.`);
      const load = s.load?.size ?? 100;
      if (!(load > 0)) wrong(`load.size is ${load}. It is what the load weighs, so it has to be above 0.`);
      if (!((s.lift ?? 0) >= 0)) wrong(`lift is ${s.lift}. It is how far the load has gone up, from 0.`);
      const pull = load / n;
      if (s.pull?.size !== undefined && Math.abs(s.pull.size - pull) > pull * 0.02) wrong(`With ${n} ropes holding ${load}, the pull is ${pen.n(pull)}, not ${s.pull.size}. Leave pull.size out, and it's worked out.`);
      const unitOf = s.unit ? ` ${s.unit}` : "";
      const step = clamp(w * 0.075, 56, 88);
      const x = (i) => w / 2 + (i - n / 2) * step;
      const [beam, topY] = [26, 26 + step * 0.95];
      const lift = s.lift ?? 0;
      const most = Math.max(maxOf(all, (a) => a.lift ?? 0), 1e-9);
      const scale = Math.min((h * 0.24) / most, (h * 0.5) / (most * n));
      const lowY = h * 0.62 - lift * scale;
      const endY = Math.min(h * 0.4 + lift * n * scale, h * 0.92);
      const even = n % 2 === 0;
      const wheel = (cx, cy) => { pen.circle([cx, cy], step / 2, "fl main tint"); pen.dot([cx, cy], "main", 5); };
      pen.in("beam", () => {
        pen.area(rect(x(0) - step, 8, step * (n + 2), beam - 8), "quiet tint");
        pen.line([[x(0) - step, beam], [x(0) + step * (n + 1), beam]], "ink w2");
      }, { back: true });
      const rope = [];
      rope.push(even ? [x(0), beam] : [x(0), n === 1 ? lowY + step / 2 : lowY]);
      const tops = [], lows = [];
      for (let i = 0; i < n; i++) {
        const goesDown = even ? i % 2 === 0 : i % 2 === 1;
        const cx = (x(i) + x(i + 1)) / 2;
        if (goesDown) { lows.push(cx); rope.push([x(i), lowY], ...g.arc([cx, lowY], step / 2, 180, 360)); }
        else { tops.push(cx); rope.push([x(i), topY], ...g.arc([cx, topY], step / 2, 180, 0)); }
      }
      rope.push([x(n), endY]);
      pen.in("wheels", () => {
        for (const cx of tops) { pen.line([[cx, beam], [cx, topY]], "ink w2"); wheel(cx, topY); }
        for (const cx of lows) wheel(cx, lowY);
        pen.label(s.wheels?.name, { at: [tops[0], topY], r: step / 2, dir: [180, 135] });
      }, { back: true });
      pen.in("rope", () => {
        pen.line(rope, "ink w2");
        pen.label(s.rope?.name, { along: [[x(0), topY + step], [x(0), lowY - 20]], side: 1 });
      });
      const middle = lows.length ? (lows[0] + lows.at(-1)) / 2 : x(0);
      const hook = lowY + step * (lows.length ? 0.95 : 0.5);
      const box = clamp(step * 1.25, 74, 110);
      pen.in("load", () => {
        if (lows.length) { if (lows.length > 1) pen.line([[lows[0], lowY], [lows.at(-1), lowY]], "ink w2"); pen.line([[middle, lowY], [middle, hook]], "ink w2"); }
        pen.area(rect(middle - box / 2, hook, box, box * 0.72), "main tint", { solid: true });
        const long = clamp(h * 0.16, 50, 110);
        pen.line([[middle, hook + box * 0.72], [middle, Math.min(h - 6, hook + box * 0.72 + long)]], "main w3", { arrow: true });
        pen.label([s.load?.name, s.unit && `${pen.n(load)}${unitOf}`].filter(Boolean).join("\n"), { at: [middle - box / 2, hook + box * 0.4], dir: [180, 200], gap: 14 });
      }, { of: s.load });
      pen.in("pull", () => {
        const long = clamp(h * 0.16, 50, 110) / n;
        pen.dot([x(n), endY], "accent", 7);
        pen.line([[x(n), endY], [x(n), Math.min(h - 6, endY + Math.max(30, long))]], "accent w3", { arrow: true });
        pen.label([s.pull?.name, s.unit && `${pen.n(pull)}${unitOf}`].filter(Boolean).join("\n"), { at: [x(n), endY + 10], dir: [0, 20], gap: 18 });
      }, { of: s.pull });
      const wayUnit = s.lengthUnit ? ` ${s.lengthUnit}` : "";
      pen.fact("load", { size: `${pen.n(load)}${unitOf}`, way: `${pen.n(lift)}${wayUnit}` });
      pen.fact("pull", { size: `${pen.n(pull)}${unitOf}`, way: `${pen.n(lift * n)}${wayUnit}` });
      pen.fact("rope", { size: `${pen.n(pull)}${unitOf}` });
    },
  };

  /* ---------- a throw ---------- */

  function flight(s) {
    const [v, a, y0, grav] = [s.speed, (s.angle ?? 45) * RAD, s.from ?? 0, s.g ?? 9.8];
    if (!(v > 0)) wrong("A path needs speed, in metres a second, above 0.");
    if (!(grav > 0)) wrong(`g is ${s.g}. It is how much faster a thing falls every second: 9.8 on the earth, 1.6 on the moon.`);
    if (!(y0 >= 0)) wrong(`from is ${y0}. It is how high above the ground the throw starts, from 0.`);
    if (!(Math.abs(s.angle ?? 45) <= 90)) wrong(`angle is ${s.angle}. It is measured from the ground up, from -90 to 90 degrees. The throw goes to the right.`);
    if (s.g === undefined && /^(k|c|m|d)m$|^(ft|feet|foot|yd|yards?|in|mi|miles?)$/i.test(s.unit ?? "")) wrong(`"unit" is "${s.unit}", and gravity is 9.8 in metres. Give everything in m, or "g" in ${s.unit}/s² as well.`);
    const [vx, vy] = [v * Math.cos(a), v * Math.sin(a)];
    const end = (vy + Math.sqrt(vy * vy + 2 * grav * y0)) / grav;
    const top = Math.max(0, vy / grav);
    if (!(end > 0)) wrong(`Thrown like this it's on the ground at once. Give it an angle above 0, or a height to start "from".`);
    return { vx, vy, y0, grav, end, top, x: (t) => vx * t, y: (t) => y0 + vy * t - (grav * t * t) / 2 };
  }

  kinds.path = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const f = flight(s);
      const others = all.map(flight);
      const reach = Math.max(...others.map((o) => o.x(o.end)));
      const high = Math.max(...others.map((o) => o.y(o.top)));
      // How long the arrow of the velocity is, in pixels for each m/s.
      const long = (h * 0.2) / Math.max(...others.map((o) => Math.hypot(o.vx, Math.max(Math.abs(o.vy), Math.abs(o.vy - o.grav * o.end)))));
      // Where it stands at the ball in each state. As the ball lands it points below the ground, and it needs room there.
      const arrows = all.flatMap((x, i) => {
        if (!x.velocity) return [];
        const [o, now] = [others[i], clamp(x.time ?? 0, 0, others[i].end)];
        return [{ x: o.x(now), y: o.y(now), across: o.vx * long, down: (o.grav * now - o.vy) * long }];
      });
      let [k, under, right] = [0, 58, 95];
      for (let i = 0; i < 4; i++) {
        // One scale both ways, or the angle would be wrong.
        k = Math.min((w - 95 - right) / Math.max(reach, 1e-9), (h - 112 - under) / Math.max(high, 1e-9));
        under = Math.max(58, ...arrows.map((a) => a.down - a.y * k + 44));
        right = Math.max(95, ...arrows.map((a) => a.across - (reach - a.x) * k + 100));
      }
      const [x0, ground] = [95 + (w - 95 - right - reach * k) / 2, h - under];
      const to = (t) => [x0 + f.x(t) * k, ground - f.y(t) * k];
      const u = s.unit ?? "m";
      const t = clamp(s.time ?? 0, 0, f.end);
      const curve = (a, b) => Array.from({ length: 49 }, (_, i) => to(a + ((b - a) * i) / 48));
      pen.in("ground", () => {
        pen.line([[x0 - 70, ground], [x0 + reach * k + 70, ground]], "ink w2");
        if (f.y0 > 0) pen.area(rect(x0 - 70, ground - f.y0 * k, 70, f.y0 * k), "quiet tint", { solid: true });
      }, { back: true });
      pen.in("path", () => {
        pen.line(curve(0, f.end), "main w2 dash");
        if (t > 0) pen.line(curve(0, t), "main w3");
        // Where it is after equal times: close together where it's slow.
        const every = s.every ?? f.end / 8;
        for (let i = 0; i * every <= f.end * 1.000001 && i < 40; i++) pen.dot(to(i * every), "main", 4);
        pen.label(s.name, { along: [to(f.end * 0.72), to(f.end * 0.8)] });
      }, { back: true });
      pen.in("angle", () => {
        if ((s.angle ?? 45) < 4) return;
        pen.line(g.arc(to(0), 60, 0, s.angle ?? 45), "ink w1");
        if (f.y0 > 0) pen.line([to(0), add(to(0), [84, 0])], "quiet w1 dash");
        pen.angle(deg(pen, s.angle ?? 45), to(0), 60, 0, s.angle ?? 45, { cls: "small" });
      }, { back: true });
      if (s.top) pen.in("top", () => {
        const p = to(f.top);
        pen.line([p, [p[0], ground]], "quiet w1 dash");
        pen.label(isObject(s.top) ? s.top.name : s.top, { at: p, dir: [90, 60, 120], gap: 12 });
      }, { of: s.top });
      if (s.lands) pen.in("lands", () => {
        const p = to(f.end);
        pen.dot(p, "ink", 6);
        pen.label(isObject(s.lands) ? s.lands.name : s.lands, { at: p, dir: [270, 300, 240], gap: 10 });
      }, { of: s.lands });
      const p = to(t);
      const v = [f.vx, -(f.vy - f.grav * t)];
      if (s.velocity) {
        const names = isObject(s.velocity) ? s.velocity : { name: s.velocity };
        // A name goes as its arrow gets too short to stand beside.
        const seen = (x) => Math.abs(x) * long > 30;
        if (Math.abs(v[0]) * long > 4) pen.in("velocity.across", () => {
          pen.line([p, add(p, [v[0], 0], long)], "accent w2", { arrow: true });
          if (seen(v[0])) pen.label(names.across, { along: [p, add(p, [v[0], 0], long)], side: v[1] < 0 ? -1 : 1, cls: "small" });
        }, { kind: "arrow", of: names });
        if (Math.abs(v[1]) * long > 4) pen.in("velocity.up", () => {
          pen.line([p, add(p, [0, v[1]], long)], "accent w2", { arrow: true });
          if (seen(v[1])) pen.label(names.up, { along: [p, add(p, [0, v[1]], long)], side: 1, cls: "small" });
        }, { kind: "arrow", of: names });
        pen.in("velocity", () => {
          const tip = add(p, v, long);
          pen.line([add(p, [v[0], 0], long), tip], "accent w1 dash");
          pen.line([add(p, [0, v[1]], long), tip], "accent w1 dash");
          pen.line([p, tip], "accent w3", { arrow: true });
          pen.label(names.name, { at: tip, dir: [g.deg(v), 0], gap: 8 });
        }, { kind: "arrow", of: names });
      }
      pen.in("ball", () => {
        pen.circle(p, 15, "fl accent full", { solid: true });
        pen.label(s.ball?.name, { at: p, r: 15, dir: [135, 180, 225] });
      }, { of: s.ball });
      pen.fact("path", { range: `${pen.n(f.x(f.end))} ${u}`, high: `${pen.n(f.y(f.top))} ${u}`, time: `${pen.n(f.end)} s` });
      pen.fact("top", { high: `${pen.n(f.y(f.top))} ${u}`, time: `${pen.n(f.top)} s` });
      pen.fact("lands", { range: `${pen.n(f.x(f.end))} ${u}`, time: `${pen.n(f.end)} s` });
      pen.fact("ball", { time: `${pen.n(t)} s`, high: `${pen.n(f.y(t))} ${u}`, along: `${pen.n(f.x(t))} ${u}` });
      pen.fact("velocity", { size: `${pen.n(Math.hypot(...v))} ${u}/s`, across: `${pen.n(v[0])} ${u}/s`, up: `${pen.n(-v[1])} ${u}/s` });
    },
  };

  /* ---------- atoms ---------- */

  const SYMBOLS = "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr".split(" ");
  const MASSES = [1.008, 4.003, 6.94, 9.012, 10.81, 12.011, 14.007, 15.999, 18.998, 20.18, 22.99, 24.305, 26.982, 28.085, 30.974, 32.06, 35.45, 39.95, 39.098, 40.078, 44.956, 47.867, 50.942, 51.996, 54.938, 55.845, 58.933, 58.693, 63.546, 65.38, 69.723, 72.63, 74.922, 78.971, 79.904, 83.798];
  /** Neutrons in the commonest kind of each atom. */
  const NEUTRONS = [0, 2, 4, 5, 6, 6, 7, 8, 10, 10, 12, 12, 14, 14, 16, 16, 18, 22, 20, 20, 24, 26, 28, 28, 30, 30, 32, 30, 34, 34, 38, 42, 42, 46, 44, 48];
  /** Pauling's electronegativity, for the atoms that molecules here are made of. */
  /** The heavier atoms that school chemistry still meets, with their masses. */
  const HEAVY = { Rb: 85.468, Sr: 87.62, Mo: 95.95, Pd: 106.42, Ag: 107.868, Cd: 112.414, Sn: 118.71, Te: 127.6, I: 126.904, Xe: 131.293, Cs: 132.905, Ba: 137.327, W: 183.84, Pt: 195.084, Au: 196.967, Hg: 200.592, Pb: 207.2, Bi: 208.98, Ra: 226, Th: 232.04, U: 238.029 };
  const massOf = (el) => MASSES[SYMBOLS.indexOf(el)] ?? HEAVY[el];
  const PULL = { H: 2.2, B: 2.04, C: 2.55, N: 3.04, O: 3.44, F: 3.98, Na: 0.93, Mg: 1.31, Si: 1.9, P: 2.19, S: 2.58, Cl: 3.16, K: 0.82, Ca: 1, Br: 2.96, I: 2.66 };

  /** Electrons in each shell: the order in which they fill, 4s before 3d, and out of the 4th shell first when some are lost. */
  function shellsOf(z, charge = 0) {
    const order = [[1, 2], [2, 2], [2, 6], [3, 2], [3, 6], [4, 2], [3, 10], [4, 6], [5, 2]];
    const shells = [0, 0, 0, 0, 0];
    let left = z - Math.min(0, charge);
    for (const [shell, room] of order) { const n = Math.min(left, room); shells[shell - 1] += n; left -= n; }
    // Chromium and copper move one down to half fill or fill the 3d.
    if (z === 24 || z === 29) { shells[2]++; shells[3]--; }
    for (let i = 0; i < Math.min(charge, z); i++) shells[shells.findLastIndex((n) => n > 0)]--;
    return shells.slice(0, shells.findLastIndex((n) => n > 0) + 1);
  }

  kinds.atom = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const z = SYMBOLS.indexOf(s.of) + 1;
      if (!z) wrong(`"${s.of}" isn't an element from H to Kr. Write its symbol, such as "Na".`);
      const charge = Math.round(s.ion ?? 0);
      if (z - charge < 0 || Math.abs(charge) > 4) wrong(`ion is ${charge}. It's the charge as a whole number, from -4 to 4, and no more than the electrons there are.`);
      const shells = shellsOf(z, charge);
      const rings = Math.max(...all.map((x) => shellsOf(SYMBOLS.indexOf(x.of) + 1, Math.round(x.ion ?? 0)).length));
      const c = [w / 2, h / 2];
      const core = clamp(h * 0.1, 46, 70);
      const gap = Math.min(100, (h / 2 - 26 - core) / rings);
      const neutrons = Math.round(s.neutrons ?? NEUTRONS[z - 1]);
      if (neutrons < 0 || neutrons > 3 * z + 2) wrong(`neutrons is ${neutrons}, and the usual ${s.of} has ${NEUTRONS[z - 1]}. Give a number near that, or leave it out.`);
      pen.in("nucleus", () => {
        pen.circle(c, core, "fl accent full", { soft: true });
        pen.label(`${z} p⁺\n${neutrons} n`, { spots: [c], cls: "small on-accent", on: true, wide: core * 2 });
      });
      if (s.nucleus) pen.in("nucleus", () => pen.label(isObject(s.nucleus) ? s.nucleus.name : s.nucleus, { at: c, r: core, dir: [200, 160, 340, 20], lead: true, gap: rings * gap + 8 }));
      shells.forEach((n, i) => {
        const isOuter = i === shells.length - 1;
        const r = core + gap * (i + 1);
        pen.in(isOuter ? "outer" : `shell${i + 1}`, () => {
          pen.circle(c, r, `ln ${isOuter ? "main" : "quiet"} w1`);
          for (let k = 0; k < n; k++) pen.circle(at(c, r, 90 - (360 * k) / n), 9, `fl ${isOuter ? "main" : "quiet"} full`, { solid: true });
          if (isOuter && s.outer) pen.label(isObject(s.outer) ? s.outer.name : s.outer, { at: at(c, r, 45), dir: [30, 0, 60, 330], gap: 24, lead: true });
          if (!isOuter) pen.label(s.shells?.[i], { at: at(c, r, 330), dir: [330, 0], gap: 24, lead: true });
        });
      });
      const electrons = shells.reduce((a, b) => a + b, 0);
      pen.in("name", () => pen.label([s.name, `${s.of}${charge ? `${"⁰¹²³⁴"[Math.abs(Math.round(charge))].replace("¹", "")}${charge > 0 ? "⁺" : "⁻"}` : ""}`].filter(Boolean).join(" · "), { corners: [0, 0, w, h], order: ["nw", "ne", "sw", "se"], cls: "strong" }), { back: true });
      pen.fact("atom", { protons: String(z), neutrons: String(neutrons), electrons: String(electrons), outer: String(shells.at(-1) ?? 0), shells: String(shells.length), mass: String(z + neutrons), charge: `${charge > 0 ? "+" : charge < 0 ? "−" : ""}${Math.abs(Math.round(charge))}` });
    },
  };

  /* ---------- molecules ---------- */

  const VALENCE = { H: [1], B: [3], C: [4], N: [3, 5], O: [2], F: [1], P: [3, 5], S: [2, 4, 6], Cl: [1], Br: [1], I: [1], Si: [4] };
  /** Small molecules by the formula everyone writes, so that nobody has to spell them out. */
  const KNOWN = {
    H2: "[H][H]", O2: "O=O", N2: "N#N", Cl2: "ClCl", F2: "FF", Br2: "BrBr", O3: "O=[O+][O-]", H2O: "O", CO2: "O=C=O", CO: "[C-]#[O+]", CH4: "C", NH3: "N", HCl: "Cl", HF: "F", HBr: "Br", H2S: "S",
    SO2: "O=S=O", SO3: "O=S(=O)=O", NO: "[N]=O", NO2: "O=[N]=O", H2O2: "OO", H2SO4: "OS(=O)(=O)O", HNO3: "O[N+](=O)[O-]", H2CO3: "OC(=O)O", C2H4: "C=C", C2H2: "C#C", C2H6: "CC", C3H8: "CCC", C6H6: "c1ccccc1",
    CH3OH: "CO", C2H5OH: "CCO", C2H6O: "CCO", CH3COOH: "CC(=O)O", C6H12O6: "OCC1OC(O)C(O)C(O)C1O", NaCl: "[Na+].[Cl-]", NaOH: "[Na+].[OH-]", MgO: "[Mg+2].[O-2]", CaO: "[Ca+2].[O-2]", CaCO3: "[Ca+2].[O-]C(=O)[O-]", BF3: "FB(F)F",
    // Several of these would be read as another molecule, or not at all, if they were taken for SMILES.
    COS: "O=C=S", CS2: "S=C=S", N2O: "[N-]=[N+]=O", HCN: "C#N", CCl4: "ClC(Cl)(Cl)Cl", CHCl3: "ClC(Cl)Cl", CF4: "FC(F)(F)F", PCl3: "ClP(Cl)Cl", SCl2: "ClSCl", HI: "I", H3PO4: "OP(=O)(O)O", C3H6: "CC=C", C4H10: "CCCC", C8H18: "CCCCCCCC",
    KCl: "[K+].[Cl-]", KOH: "[K+].[OH-]", LiF: "[Li+].[F-]", MgCl2: "[Mg+2].[Cl-].[Cl-]", CaCl2: "[Ca+2].[Cl-].[Cl-]", AgCl: "[Ag+].[Cl-]", CuO: "[Cu+2].[O-2]", FeO: "[Fe+2].[O-2]", Fe2O3: "[Fe+3].[Fe+3].[O-2].[O-2].[O-2]", NH4Cl: "[NH4+].[Cl-]", NaHCO3: "[Na+].OC(=O)[O-]",
    Na: "[Na]", Mg: "[Mg]", Fe: "[Fe]", Cu: "[Cu]", Zn: "[Zn]", Ca: "[Ca]", Al: "[Al]", K: "[K]", S: "[S]", C: "[C]",
  };

  /** In a reaction every hydrogen is drawn as an atom of its own. Sugar has room for them as a chain, the form it also takes in water. */
  const CHAINS = { C6H12O6: "O=CC(O)C(O)C(O)C(O)CO" };

  /** Reads SMILES, the line that says which atoms hang together: CC(=O)O is acetic acid. Hydrogens are filled in by valence. */
  function molecule(text) {
    const source = Object.hasOwn(KNOWN, text) ? KNOWN[text] : text;
    const atoms = [], bonds = [], open = new Map(), stack = [];
    let last = -1, order = 0;
    const lost = (i) => wrong(`The structure "${text}" can't be read at "${source.slice(i, i + 6)}". Write it as SMILES, such as CC(=O)O, or a small formula such as H2O.`);
    const join = (a, b, n) => { bonds.push({ a, b, n: n || (atoms[a].ring && atoms[b].ring ? 1.5 : 1) }); };
    for (let i = 0; i < source.length;) {
      const rest = source.slice(i);
      const box = /^\[(\d*)([A-Z][a-z]?|[cnops])(@*)(H(\d*))?([+-]\d*|\++|-+)?\]/.exec(rest);
      const m = box ?? /^(Cl|Br|[BCNOPSFI]|[cnops])/.exec(rest);
      if (m) {
        const raw = box ? m[2] : m[1];
        const el = raw[0].toUpperCase() + raw.slice(1);
        const sign = box?.[6] ?? "";
        const charge = sign ? (sign[0] === "+" ? 1 : -1) * (Number(sign.slice(1)) || sign.length) : 0;
        atoms.push({ el, ring: raw === raw.toLowerCase(), charge, h: box ? (box[4] ? Number(box[5] || 1) : 0) : null });
        if (last >= 0) join(last, atoms.length - 1, order);
        last = atoms.length - 1;
        order = 0;
        i += m[0].length;
      } else if ("-=#:".includes(source[i])) { order = { "-": 1, "=": 2, "#": 3, ":": 1.5 }[source[i]]; i++; }
      else if (source[i] === "(") { stack.push(last); i++; }
      else if (source[i] === ")") { if (!stack.length) lost(i); last = stack.pop(); i++; }
      else if (source[i] === ".") { last = -1; i++; }
      else if (/\d/.test(source[i])) {
        if (open.has(source[i])) { const o = open.get(source[i]); join(o.at, last, order || o.order); open.delete(source[i]); } else open.set(source[i], { at: last, order });
        order = 0;
        i++;
      } else if (/[\\/]/.test(source[i])) i++;
      else lost(i);
    }
    if (!atoms.length || open.size || stack.length) lost(source.length);
    if (atoms.length > 60) wrong(`"${text.slice(0, 30)}…" has ${atoms.length} atoms, and that's more than a drawing can show. Use a smaller molecule.`);
    for (const a of atoms) if (!massOf(a.el)) wrong(`"${a.el}" in "${text}" isn't an element that can be drawn. Correct it.`);
    pairUp(text, atoms, bonds);
    atoms.forEach((a, i) => {
      a.bonds = bonds.filter((b) => b.a === i || b.b === i);
      const used = a.bonds.reduce((n, b) => n + b.n, 0);
      const room = VALENCE[a.el];
      if (a.h === null) {
        const fits = room?.find((v) => v >= used);
        if (fits === undefined) wrong(`In "${text}", an atom ${a.el} has ${used} bonds, and ${a.el} makes ${room?.join(" or ")}. Correct the structure.`);
        a.h = fits - used;
      }
    });
    return { atoms, bonds };
  }
  /**
   * Which bonds of an aromatic ring are drawn double: each atom has one, apart from those that give the ring a pair of their
   * own, such as the N with its hydrogen in pyrrole and the O in furan.
   */
  function pairUp(text, atoms, bonds) {
    const loose = bonds.filter((b) => b.n === 1.5);
    if (!loose.length) return;
    for (const b of loose) { b.n = 1; b.inRing = true; }
    const count = (i, of = bonds) => of.filter((b) => b.a === i || b.b === i);
    const wants = new Set(atoms.map((_, i) => i).filter((i) => {
      const a = atoms[i];
      if (!count(i, loose).length || count(i).some((b) => b.n === 2)) return false;
      return a.el === "C" ? !a.charge : (a.el === "N" || a.el === "P") && a.charge >= 0 && !a.h && (a.charge > 0 || count(i).length < 3);
    }));
    let tries = 0;
    const next = () => {
      // The one with the least choice first, so a wrong turn shows at once.
      let best = null;
      for (const i of wants) {
        const ways = count(i, loose).filter((b) => wants.has(b.a === i ? b.b : b.a));
        if (!best || ways.length < best.ways.length) best = { i, ways };
      }
      if (!best) return true;
      for (const b of best.ways) {
        if (++tries > 5000) return false;
        wants.delete(b.a); wants.delete(b.b); b.n = 2;
        if (next()) return true;
        wants.add(b.a); wants.add(b.b); b.n = 1;
      }
      return false;
    };
    if (!next()) wrong(`The ring in "${text}" can't have its double bonds as it is written. An N in a ring that carries a hydrogen is [nH], as in c1cc[nH]c1. Or write the double bonds yourself, as in C1=CC=CC=C1.`);
  }
  const chargeOf = ({ atoms }) => atoms.reduce((n, a) => n + a.charge, 0);
  function countOf({ atoms }) {
    const n = {};
    for (const a of atoms) { n[a.el] = (n[a.el] ?? 0) + 1; if (a.h) n.H = (n.H ?? 0) + a.h; }
    return n;
  }
  const small = (n) => String(n).replace(/\d/g, (d) => "₀₁₂₃₄₅₆₇₈₉"[d]);
  /** With carbon: carbon, hydrogen, then the alphabet. Without: what gives its electrons away comes first, as in NaCl and H₂SO₄, and hydrogen last in NH₃. */
  function formulaOf(n) {
    const isAmmonia = Object.keys(n).every((k) => "HNP".includes(k));
    const rank = (k) => (k === "H" && isAmmonia ? 9 : PULL[k] ?? 1.5);
    const order = n.C ? ["C", "H", ...Object.keys(n).filter((k) => k !== "C" && k !== "H").sort()] : Object.keys(n).sort((a, b) => rank(a) - rank(b));
    return order.filter((k) => n[k]).map((k) => `${k}${n[k] > 1 ? small(n[k]) : ""}`).join("");
  }
  const superscript = (charge) => (charge ? `${Math.abs(charge) > 1 ? [...String(Math.abs(charge))].map((d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d]).join("") : ""}${charge > 0 ? "⁺" : "⁻"}` : "");
  /** What a molecule is called on the drawing: the formula as everyone writes it, or else the one that is counted. */
  const nameOf = (text, m, formula) => (formula ?? (Object.hasOwn(KNOWN, text) ? text : null))?.replace(/\d+/g, small) ?? `${formulaOf(countOf(m))}${superscript(chargeOf(m))}`;
  function countFormula(text) {
    const n = {};
    const plain = String(text).replace(/[₀-₉]/g, (d) => "₀₁₂₃₄₅₆₇₈₉".indexOf(d));
    const read = (s, times) => {
      for (const m of s.matchAll(/\(([^()]*)\)(\d*)|([A-Z][a-z]?)(\d*)/g)) {
        if (m[1] !== undefined) read(m[1], times * Number(m[2] || 1));
        else n[m[3]] = (n[m[3]] ?? 0) + times * Number(m[4] || 1);
      }
    };
    read(plain, 1);
    return n;
  }
  const sameCount = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => (a[k] ?? 0) === (b[k] ?? 0));

  /** Adds the hydrogens as atoms of their own. */
  function withHydrogens(m) {
    const atoms = m.atoms.map((a) => ({ ...a }));
    const bonds = m.bonds.map((b) => ({ ...b }));
    m.atoms.forEach((a, i) => { for (let k = 0; k < a.h; k++) { atoms.push({ el: "H", charge: 0, h: 0 }); bonds.push({ a: i, b: atoms.length - 1, n: 1 }); } atoms[i].h = 0; });
    return { atoms, bonds };
  }
  const outerOf = (el) => { const z = SYMBOLS.indexOf(el) + 1; if (el === "I") return 7; if (!z) return 0; const n = shellsOf(z).at(-1); return z > 20 && z < 31 ? 2 : n; };
  /** Pairs of electrons an atom keeps to itself. */
  const lonePairs = (m, i) => { const a = m.atoms[i]; const used = m.bonds.filter((b) => b.a === i || b.b === i).reduce((n, b) => n + b.n, 0) + (a.h ?? 0); return Math.max(0, Math.floor((outerOf(a.el) - a.charge - used) / 2)); };
  /** Angles measured on real molecules, and on one ion. Others follow from how many pairs push each other apart. */
  const MEASURED = { "O|H,H": 104.5, "S|H,H": 92.1, "S|O,O": 119.3, "O|O,O": 116.8, "N|O,O": 134.1, "O|Cl,Cl": 110.9, "O|F,F": 103.1, "S|Cl,Cl": 103, "O|Cl,H": 102.5, "N|O,O|-1": 115.4, "N|H,H,H": 107, "P|H,H,H": 93.5 };

  /** Where the atoms go, one bond long apart. */
  function arrange(m) {
    const near = m.atoms.map((_, i) => m.bonds.filter((b) => b.a === i || b.b === i).map((b) => ({ to: b.a === i ? b.b : b.a, n: b.n })));
    const spots = [];
    const pieces = [];
    const hubs = m.atoms.map((_, i) => i).filter((i) => near[i].length > 1);
    // One atom in the middle and the others around it: the true angle, when the drawing is flat enough to have one.
    if (hubs.length === 1 && near[hubs[0]].length <= 4 && near[hubs[0]].length === m.atoms.length - 1) {
      const [hub] = hubs;
      const around = near[hub];
      const pairs = lonePairs(m, hub);
      const charge = chargeOf(m);
      const others = around.map((x) => m.atoms[x.to].el).sort();
      const known = MEASURED[`${m.atoms[hub].el}|${others.join()}${charge ? `|${charge}` : ""}`];
      const alike = new Set(others).size === 1 && new Set(around.map((x) => x.n)).size === 1;
      // Nothing measured: with one pair or two it's drawn about right, and no number is claimed.
      const angle = around.length === 2 ? known ?? (pairs === 0 || pairs > 2 ? 180 : pairs === 1 ? 118 : 104.5) : known ?? (pairs || !alike ? null : around.length === 3 ? 120 : 109.5);
      const isSure = known !== undefined || angle === 180 || (around.length > 2 && angle !== null);
      const dirs = around.length === 2 ? [270 - angle / 2, 270 + angle / 2] : around.length === 3 ? (pairs ? [205, 270, 335] : [90, 210, 330]) : [90, 0, 270, 180];
      spots[hub] = [0, 0];
      around.forEach((x, i) => (spots[x.to] = at([0, 0], 1, dirs[i])));
      // Two bonds lie in the paper at their true angle, and so do three that are all alike. Others stick out of it.
      const isFlat = around.length === 2 || angle === 120;
      return { spots, angle: isSure ? { hub, value: angle, isFlat, from: around.length === 2 ? dirs[0] : 210, to: around.length === 2 ? dirs[1] : 330 } : null };
    }
    const cross4 = m.atoms.some((a) => a.el === "H") && m.atoms.length > 2; // written out with all its hydrogens: right angles, as in a structural formula
    const ringOf = rings(near);
    const put = (i, p) => { spots[i] = p; };
    const placeRing = (ring, start, dir) => {
      const n = ring.length;
      const R = 0.5 / Math.sin(Math.PI / n);
      const k = ring.indexOf(start);
      const middle = add(spots[start], dir, R);
      const a0 = g.deg(sub(spots[start], middle));
      for (let j = 0; j < n; j++) { const i = ring[(k + j) % n]; if (!spots[i]) put(i, at(middle, R, a0 + (360 * j) / n)); }
    };
    const grow = (i, from) => {
      const ring = ringOf[i];
      if (ring && ring.some((x) => !spots[x])) {
        placeRing(ring, i, from ? unit(sub(spots[i], spots[from.at])) : [0, 1]);
        for (const x of ring) if (x !== i) grow(x, { at: i, inRing: true });
      }
      const todo = near[i].filter((x) => !spots[x.to]);
      if (!todo.length) return;
      const placed = near[i].filter((x) => spots[x.to]).map((x) => g.deg(sub(spots[x.to], spots[i])));
      let dirs;
      if (!placed.length) dirs = cross4 || m.atoms.length === 2 ? [0, 180, 90, 270] : [30, 150, 270, 90];
      else if (placed.length >= 2) {
        const out = g.deg(placed.map(way).reduce((a, b) => add(a, b)).map((x) => -x));
        dirs = todo.length > 1 ? [out - 35, out + 35] : [out];
      } else {
        const back = placed[0] + 180;
        const straight = near[i].length === 2 && near[i].some((x) => x.n === 3) || (near[i].length === 2 && near[i].every((x) => x.n === 2));
        if (straight) dirs = [back];
        else if (cross4) dirs = [back, back + 90, back - 90];
        else if (near[i].length === 4) dirs = [back, back + 90, back - 90];
        else { const s = (from?.zig ?? 1); dirs = [back - 60 * s, back + 60 * s]; todo.zig = -s; }
      }
      // The chain goes straight on, and hydrogens and side groups take what is left.
      const weight = (x) => (m.atoms[x.to].el === "H" ? 0 : 1 + near[x.to].length);
      todo.sort((a, b) => weight(b) - weight(a));
      const free = dirs.filter((d) => near[i].every((x) => !spots[x.to] || Math.abs(((g.deg(sub(spots[x.to], spots[i])) - d + 540) % 360) - 180) > 25));
      todo.forEach((x, k) => {
        // Where that would land on an atom of another branch, the nearest direction that is free.
        const clear = (d) => { const p = at(spots[i], 1, d); return spots.every((q) => far(p, q) > 0.75); };
        const wish = free[k] ?? 45 + k * 90;
        put(x.to, at(spots[i], 1, [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180].map((off) => wish + off).find(clear) ?? wish));
      });
      for (const x of todo) grow(x.to, { at: i, zig: todo.zig ?? 1 });
    };
    m.atoms.forEach((_, i) => {
      if (spots[i]) return;
      const before = new Set(Object.keys(spots).map(Number));
      const start = m.atoms.findIndex((a, j) => !spots[j] && connected(near, i).has(j) && a.el !== "H" && near[j].filter((x) => m.atoms[x.to].el !== "H").length <= 1);
      const first = start >= 0 ? start : i;
      put(first, [0, 0]);
      grow(first, null);
      pieces.push(m.atoms.map((_, j) => j).filter((j) => spots[j] && !before.has(j)));
    });
    // Ions that aren't bonded stand side by side.
    let x = 0;
    for (const piece of pieces) {
      const lo = Math.min(...piece.map((i) => spots[i][0]));
      const hi = Math.max(...piece.map((i) => spots[i][0]));
      for (const i of piece) spots[i] = [spots[i][0] - lo + x, spots[i][1]];
      x += hi - lo + 1.1;
    }
    for (let i = 0; i < spots.length; i++) for (let j = 0; j < i; j++) if (far(spots[i], spots[j]) < 0.55) wrong(`This molecule can't be laid out flat without two atoms on top of each other. Use a smaller one, or leave out "hydrogens".`);
    return { spots, angle: null };
  }
  function connected(near, i) {
    const seen = new Set([i]);
    for (const x of seen) for (const y of near[x]) seen.add(y.to);
    return seen;
  }
  /** The smallest ring each atom is in. */
  function rings(near) {
    return near.map((_, i) => {
      let best = null;
      for (const first of near[i]) {
        const paths = [[i, first.to]];
        const seen = new Set([i, first.to]);
        while (paths.length && !best) {
          const path = paths.shift();
          for (const x of near[path.at(-1)]) {
            if (x.to === i && path.length > 2) { best = path; break; }
            if (!seen.has(x.to)) { seen.add(x.to); paths.push([...path, x.to]); }
          }
        }
        if (best) break;
      }
      return best;
    });
  }

  /** Draws a molecule around a middle. Gives how much room it took. */
  function drawMolecule(pen, m, middle, bond, opts = {}) {
    const { spots, angle } = arrange(m);
    const [xs, ys] = [spots.map((p) => p[0]), spots.map((p) => p[1])];
    const o = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const p = spots.map((s) => add(middle, sub(s, o), bond));
    const r = (i) => (m.atoms[i].el === "H" ? 0.21 : 0.29) * bond;
    const numbered = {};
    const names = m.atoms.map((a) => `${a.el}.${(numbered[a.el] = (numbered[a.el] ?? 0) + 1)}`);
    for (const b of m.bonds) pen.in(`${opts.id ?? ""}bonds`, () => {
      const u = unit(sub(p[b.b], p[b.a]));
      const [from, to] = [add(p[b.a], u, r(b.a) + 2), add(p[b.b], u, -r(b.b) - 2)];
      const n = [u[1], -u[0]];
      const gap = Math.max(5, bond * 0.055);
      for (const k of b.n === 1 ? [0] : b.n === 2 ? [-1, 1] : [-2, 0, 2]) pen.line([add(from, n, k * gap), add(to, n, k * gap)], bond > 60 ? "ink w3" : "ink w2");
    }, { back: opts.plain });
    m.atoms.forEach((a, i) => {
      pen.in(`${opts.id ?? ""}${names[i]}`, () => {
        pen.circle(p[i], r(i), `fl atom-${/^(H|C|N|O|S|P|F|Cl|Br|Na|K|Mg|Ca)$/.test(a.el) ? a.el : "x"}`, { solid: !a.h });
        const text = `${a.el}${a.h ? `H${a.h > 1 ? small(a.h) : ""}` : ""}${superscript(a.charge)}`;
        const cls = `atom${/^(H|S)$/.test(a.el) ? " dark" : ""}`;
        const fits = (size) => pen.size(text, `${cls}${size}`).w <= 2 * r(i) + 2;
        if (bond >= 46) pen.label(text, { spots: [p[i]], on: true, cls: `${cls}${bond > 140 && fits(" big") ? " big" : bond < 90 || !fits("") ? " small" : ""}`, gap: 0 });
      }, { back: opts.plain });
      if (opts.pairs) {
        const n = lonePairs(m, i);
        const used = m.bonds.filter((b) => b.a === i || b.b === i).map((b) => g.deg(sub(p[b.a === i ? b.b : b.a], p[i])));
        const free = [90, 45, 135, 0, 180, 270, 315, 225].map((d) => ({ d, off: Math.min(180, ...used.map((x) => Math.abs(((d - x + 540) % 360) - 180))) })).sort((x, y) => y.off - x.off);
        const chosen = [];
        if (used.length === 2 && n === 2) { const out = g.deg(used.map(way).reduce((x, y) => add(x, y)).map((x) => -x)); chosen.push(out - 38, out + 38); }
        for (const f of free) if (chosen.length < n && chosen.every((d) => Math.abs(((d - f.d + 540) % 360) - 180) > 60)) chosen.push(f.d);
        if (n) pen.in(`${opts.id ?? ""}pairs`, () => { for (const d of chosen.slice(0, n)) for (const k of [-1, 1]) pen.dot(at(p[i], r(i) + 11, d + (k * 380) / (r(i) + 11)), "accent", 4.5); }, { of: isObject(opts.pairs) ? opts.pairs : undefined });
      }
    });
    if (opts.pairs?.name) pen.in(`${opts.id ?? ""}pairs`, () => { const i = m.atoms.findIndex((_, k) => lonePairs(m, k)); if (i >= 0) pen.label(opts.pairs.name, { at: p[i], r: r(i) + 18, dir: [30, 150, 0, 180], gap: 10 }); }, { of: opts.pairs });
    if (opts.charges) m.atoms.forEach((a, i) => {
      const pull = m.bonds.reduce((n, b) => n + (b.a === i || b.b === i ? ((PULL[a.el] ?? 2.2) - (PULL[m.atoms[b.a === i ? b.b : b.a].el] ?? 2.2)) * b.n : 0), 0);
      if (Math.abs(pull) >= 0.4) pen.in("charges", () => pen.label(pull > 0 ? "δ−" : "δ+", { at: p[i], r: r(i), dir: pull > 0 ? [0, 90, 180] : [270, 0, 180], gap: 5, cls: pull > 0 ? "accent" : "main" }), { of: isObject(opts.charges) ? opts.charges : undefined });
    });
    if (opts.angle && angle?.isFlat && angle.value < 180) pen.in("angle", () => {
      pen.line(g.arc(p[angle.hub], bond * 0.52, angle.from, angle.to), "accent w2");
      pen.angle(`${pen.n(angle.value, 4)}°`, p[angle.hub], bond * 0.52, angle.from, angle.to, { cls: "strong" });
    }, { of: isObject(opts.angle) ? opts.angle : undefined });
    return { spots: p, angle, names };
  }
  const spanOf = (m) => { const { spots } = arrange(m); const [xs, ys] = [spots.map((p) => p[0]), spots.map((p) => p[1])]; return [Math.max(...xs) - Math.min(...xs) + 0.6, Math.max(...ys) - Math.min(...ys) + 0.6]; };

  kinds.molecule = {
    draw(pen, s) {
      const { w, h } = pen;
      const bare = molecule(s.of ?? "");
      const n = countOf(bare);
      const called = nameOf(s.of, bare, s.formula);
      if (s.formula && !sameCount(countFormula(s.formula), n)) wrong(`"${s.of}" is ${formulaOf(n)}, not ${s.formula}. Correct the structure or the formula.`);
      const isSmall = bare.atoms.length + (n.H ?? 0) <= 9;
      const m = s.hydrogens ?? isSmall ? withHydrogens(bare) : bare;
      if (m.atoms.length > 26) wrong(`This molecule has ${m.atoms.length} atoms to draw, and 26 fit. Set "hydrogens": false, or use a smaller one.`);
      const [wide, high] = spanOf(m);
      const bond = Math.min(230, (w - 150) / wide, (h - 170) / high);
      drawMolecule(pen, m, [w / 2, h / 2 - (s.name ? 16 : 0)], bond, { pairs: s.pairs, charges: s.charges, angle: s.angle });
      const under = Math.min(h - 24, h / 2 + (high / 2) * bond + 70);
      pen.in("name", () => pen.label([s.name, called].filter(Boolean).join(" · "), { spots: [[w / 2, under], [w / 2, h - 22], [w / 2, 22]], cls: "strong", wide: 500 }), { back: true });
      const { angle } = arrange(m);
      if (s.angle && !angle) wrong(`"angle" marks the angle at the one atom in the middle, and there is none here whose angle is known. Leave "angle" out.`);
      if (s.angle && !angle.isFlat) wrong(`The angle in ${called} is ${pen.n(angle.value, 4)}°, and on a flat drawing it can't be true. Leave "angle" out, and say {molecule.angle} in a line.`);
      pen.fact("molecule", { formula: called, atoms: String(Object.values(n).reduce((a, b) => a + b, 0)), ...(angle && { angle: `${pen.n(angle.value, 4)}°` }), mass: pen.n(Object.entries(n).reduce((a, [el, k]) => a + k * massOf(el), 0)) });
    },
  };

  kinds.reaction = {
    draw(pen, s) {
      const { w, h } = pen;
      const sides = [s.from, s.to].map((side) => list(side).map((x) => ({ ...x, n: Math.round(x.n ?? 1), m: withHydrogens(molecule(Object.hasOwn(CHAINS, x.of) ? CHAINS[x.of] : x.of ?? "")) })));
      if (sides.some((side) => !side.length)) wrong('A reaction needs molecules on both sides, in "from" and "to", such as {"n": 2, "of": "H2"}.');
      const sum = (side) => { const n = {}; for (const x of side) for (const [el, k] of Object.entries(countOf(x.m))) n[el] = (n[el] ?? 0) + k * x.n; return n; };
      const [a, b] = sides.map(sum);
      if (!sameCount(a, b)) {
        const off = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => (a[k] ?? 0) !== (b[k] ?? 0)).map((k) => `${k}: ${a[k] ?? 0} before and ${b[k] ?? 0} after`);
        wrong(`This reaction isn't balanced. ${off.join(", ")}. Change the numbers "n" until every kind of atom is there as often after as before.`);
      }
      const [before, after] = sides.map((side) => side.reduce((n, x) => n + chargeOf(x.m) * x.n, 0));
      if (before !== after) wrong(`The charges aren't balanced: ${before} before and ${after} after. Add the ions that are missing, or change the numbers "n".`);
      const all = sides.flat();
      const total = all.reduce((n, x) => n + x.n, 0);
      if (total > 20) wrong(`These are ${total} molecules, and 20 fit. Use a smaller reaction, or one with smaller numbers.`);
      // Every molecule in one size, in a column for each kind, with the signs between them.
      const spans = all.map((x) => spanOf(x.m));
      const columns = all.map((x) => (x.n > 3 ? 2 : 1));
      const sign = 56;
      const width = all.reduce((n, _, i) => n + spans[i][0] * columns[i] + 0.3 * columns[i], 0);
      const height = Math.max(...all.map((x, i) => Math.ceil(x.n / columns[i]) * (spans[i][1] + 0.35)));
      const bond = Math.min(110, (w - 40 - sign * all.length) / width, (h - 150) / height);
      let x = (w - bond * width - sign * (all.length - 1)) / 2;
      const y = (h - 90) / 2;
      const under = Math.min(h - 40, y + (height * bond) / 2 + 60);
      all.forEach((x1, i) => {
        const wide = (spans[i][0] + 0.3) * columns[i] * bond;
        const id = x1.id ?? (typeof x1.of === "string" && Object.hasOwn(KNOWN, x1.of) ? x1.of : `m${i + 1}`);
        const rows = Math.ceil(x1.n / columns[i]);
        pen.in(id, () => {
          for (let k = 0; k < x1.n; k++) {
            const [col, row] = [k % columns[i], Math.floor(k / columns[i])];
            drawMolecule(pen, x1.m, [x + (col + 0.5) * (spans[i][0] + 0.3) * bond, y + (row - (rows - 1) / 2) * (spans[i][1] + 0.35) * bond], bond, { id: `${id}.${k}.`, plain: false });
          }
          pen.label(`${x1.n > 1 ? `${x1.n} ` : ""}${nameOf(x1.of, x1.m)}${x1.name ? `\n${x1.name}` : ""}`, { spots: [[x + wide / 2, under], [x + wide / 2, h - 40]], cls: "strong", wide: Math.max(150, wide + 30) });
        });
        x += wide;
        if (i === all.length - 1) return;
        const m = [x + sign / 2, y];
        if (i === sides[0].length - 1) pen.line([[m[0] - 22, m[1]], [m[0] + 24, m[1]]], "ink w3", { arrow: true });
        else { pen.line([[m[0] - 10, m[1]], [m[0] + 10, m[1]]], "ink w2"); pen.line([[m[0], m[1] - 10], [m[0], m[1] + 10]], "ink w2"); }
        x += sign;
      });
      for (const [el, n] of Object.entries(a)) pen.fact(el, { count: String(n) });
    },
  };

  /* ---------- circuits ---------- */

  /** Resistance of a piece, and then the current and voltage in every part of it. */
  function resistanceOf(x) {
    if (Array.isArray(x)) return x.reduce((r, y) => r + resistanceOf(y), 0);
    if (x.beside) { const g0 = x.beside.reduce((n, b) => { const r = resistanceOf(list(b)); return n + (r === 0 ? Infinity : 1 / r); }, 0); return g0 === 0 ? Infinity : 1 / g0; }
    if (x.is === "switch") return x.closed === false ? Infinity : 0;
    if (x.is === "ammeter") return 0;
    if (x.is === "voltmeter") return Infinity;
    if (x.ohms !== undefined && !(x.ohms > 0)) wrong(`"${x.id ?? x.name ?? x.is ?? "lamp"}" has ${x.ohms} ohms. It has to be above 0. A part that lets everything through is a closed switch.`);
    return x.ohms ?? 10;
  }
  function currents(x, volts, amps, out) {
    if (Array.isArray(x)) {
      const open = x.filter((y) => resistanceOf(y) === Infinity);
      for (const y of x) {
        const r = resistanceOf(y);
        // Where the way is broken, the whole voltage stands across the break.
        currents(y, amps ? r * amps : r === Infinity && open.length === 1 ? volts : 0, amps, out);
      }
    } else if (x.beside) {
      // A branch with nothing in its way takes all of the current, and the others get none: a lamp with a closed switch beside it is dark.
      const each = x.beside.map((b) => resistanceOf(list(b)));
      const bare = each.filter((r) => r === 0).length;
      x.beside.forEach((b, i) => currents(list(b), volts, each[i] === Infinity ? 0 : bare ? (each[i] === 0 ? amps / bare : 0) : volts / each[i], out));
    }
    else out.set(x, { volts, amps, watts: volts * amps });
  }

  kinds.circuit = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const solve = (x) => {
        const [loop, volts] = [list(x.loop), x.battery?.volts ?? 6];
        if (!(volts > 0)) wrong(`battery.volts is ${volts}. It has to be above 0: the plus is always on the side where "loop" starts.`);
        const r = resistanceOf(loop);
        if (r === 0) wrong("Nothing in this circuit holds the current back, so it would be a short circuit. Add a lamp or a resistor.");
        const out = new Map();
        currents(loop, volts, r === Infinity ? 0 : volts / r, out);
        return { loop, volts, amps: r === Infinity ? 0 : volts / r, out };
      };
      const { loop, volts, amps, out } = solve(s);
      if (!loop.length) wrong('The circuit has nothing in its "loop". List what the current goes through, starting at the plus of the battery.');
      const brightest = Math.max(1e-9, ...all.flatMap((x) => [...solve(x).out].filter(([p]) => (p.is ?? "lamp") === "lamp").map(([, v]) => v.watts)));

      // Rows as high as there is room for, and the parts grow with them.
      const rows = (x) => (Array.isArray(x) ? Math.max(1, ...x.map(rows)) : x.beside ? x.beside.reduce((n, b) => n + rows(list(b)), 0) : 1);
      const TALL = clamp((h - 150) / rows(loop), 120, 178);
      const grown = TALL / 132;
      const sizeOf = (x, wide) => {
        if (Array.isArray(x)) { const parts = x.map((y) => sizeOf(y, wide)); return { w: parts.reduce((n, p) => n + p.w, 0), h: Math.max(TALL, ...parts.map((p) => p.h)) }; }
        if (x.beside) { const parts = x.beside.map((b) => sizeOf(list(b), wide)); return { w: Math.max(...parts.map((p) => p.w)) + 70, h: parts.reduce((n, p) => n + p.h, 0) }; }
        return { w: wide, h: TALL };
      };
      let wide = 250;
      while (wide > 120 && sizeOf(loop, wide).w > w - 120) wide -= 10;
      const need = sizeOf(loop, wide);
      if (need.w > w - 80 || need.h > h - 100) wrong(`This circuit needs more room than there is: ${need.w > w - 80 ? "too many parts one after another" : "too many branches beside each other"}. Take some out.`);
      const box = [Math.max(40, (w - need.w) / 2 - 60), 14 + need.h / 2, Math.min(w - 40, (w + need.w) / 2 + 60), h - 56];
      const wire = (points, flowing) => pen.in("wire", () => {
        pen.line(points, "ink w2");
        for (let i = 1; flowing && i < points.length; i++) if (far(points[i - 1], points[i]) > 70) { const u = unit(sub(points[i], points[i - 1])); const m = mix(points[i - 1], points[i]); pen.line([add(m, u, -14), add(m, u, 10)], "accent w3", { arrow: true, ghost: true }); }
      }, { back: true });

      const count = {};
      const piece = (x, x0, y, width, flows) => {
        if (Array.isArray(x)) {
          if (!x.length) return wire([[x0, y], [x0 + width, y]], flows); // a branch that is only a wire
          const parts = x.map((p) => sizeOf(p, wide).w);
          const spare = (width - parts.reduce((a, b) => a + b, 0)) / x.length;
          let at0 = x0;
          x.forEach((p, i) => { piece(p, at0, y, parts[i] + spare, flows); at0 += parts[i] + spare; });
          return;
        }
        if (x.beside) {
          const highs = x.beside.map((b) => sizeOf(list(b), wide).h);
          let y0 = y - highs.reduce((a, b) => a + b, 0) / 2;
          const [l, r] = [x0 + 34, x0 + width - 34];
          const ys = highs.map((k) => { const m = y0 + k / 2; y0 += k; return m; });
          wire([[x0, y], [l, y]], false);
          wire([[r, y], [x0 + width, y]], false);
          wire([[l, ys[0]], [l, ys.at(-1)]], false);
          wire([[r, ys[0]], [r, ys.at(-1)]], false);
          for (const p of [[l, y], [r, y]]) pen.dot(p, "ink", 5);
          x.beside.forEach((b, i) => piece(list(b), l, ys[i], r - l, flows));
          return;
        }
        const kind = x.is ?? "lamp";
        const id = x.id ?? `${kind}${(count[kind] = (count[kind] ?? 0) + 1)}`;
        const known = out.get(x);
        const c = [x0 + width / 2, y];
        const half = ({ lamp: 27, resistor: 38, switch: 32, ammeter: 25, voltmeter: 25 }[kind] ?? wrong(`A circuit has no "${kind}". It can have: lamp, resistor, switch, ammeter, voltmeter.`)) * grown;
        const halo = 16 * grown;
        wire([[x0, y], [c[0] - half, y]], known.amps > 1e-9);
        wire([[c[0] + half, y], [x0 + width, y]], false);
        pen.in(id, () => {
          if (kind === "lamp") {
            const glow = known.watts / brightest;
            if (glow > 0.01) { for (const k of [1, 0.6]) pen.circle(c, half + halo * k * Math.sqrt(glow), "glow", { ghost: true }); }
            pen.circle(c, half, `fl ${glow > 0.01 ? "lit" : "paper"}`, { solid: true });
            pen.circle(c, half, "ln ink w2");
            for (const d of [45, 135]) pen.line([at(c, half, d), at(c, half, d + 180)], "ink w2");
          } else if (kind === "resistor") pen.area(rect(c[0] - half, y - 16 * grown, half * 2, 32 * grown), "paper edge", { solid: true });
          else if (kind === "switch") {
            const closed = x.closed !== false;
            pen.dot([c[0] - half, y], "ink", 6);
            pen.dot([c[0] + half, y], "ink", 6);
            pen.line([[c[0] - half, y], closed ? [c[0] + half, y] : at([c[0] - half, y], half * 2, 32)], "ink w3");
          } else {
            pen.circle(c, half, "fl paper", { solid: true });
            pen.circle(c, half, "ln ink w2");
            pen.label(kind === "ammeter" ? "A" : "V", { spots: [c], on: true, cls: "strong" });
          }
          const value = kind === "ammeter" ? `${pen.n(known.amps)} A` : kind === "voltmeter" ? `${pen.n(known.volts)} V` : (kind === "resistor" || x.ohms) && kind !== "switch" && !/Ω/.test(x.name ?? "") ? `${pen.n(resistanceOf(x))} Ω` : "";
          pen.label([x.name, value].filter(Boolean).join(kind === "switch" ? "\n" : ", "), { at: c, r: kind === "resistor" ? 16 * grown : kind === "lamp" ? half + halo : half, dir: [270, 90], gap: 6, cls: "small", wide: width + 30 });
        });
        pen.fact(id, { amps: `${pen.n(known.amps)} A`, volts: `${pen.n(known.volts)} V`, watts: `${pen.n(known.watts)} W` });
      };
      const [x0, y0, x1, y1] = box;
      const m = (x0 + x1) / 2;
      // The plus is on the left, so the current goes up there and through the parts in the order they are written.
      wire([[m - 9, y1], [x0, y1], [x0, y0], [(w - need.w) / 2, y0]], amps > 0);
      wire([[(w + need.w) / 2, y0], [x1, y0], [x1, y1], [m + 9, y1]], amps > 0);
      piece(loop, (w - need.w) / 2, y0, need.w, amps > 0);
      pen.in("battery", () => {
        pen.line([[m - 9, y1 - 30], [m - 9, y1 + 30]], "ink w2");
        pen.line([[m + 9, y1 - 16], [m + 9, y1 + 16]], "ink w4");
        pen.label("+", { spots: [[m - 28, y1 - 20]], cls: "small", on: true });
        pen.label([s.battery?.name, `${pen.n(volts)} V`].filter(Boolean).join(", "), { at: [m, y1], r: 30, dir: [90, 270], gap: 6, cls: "small", wide: 400, lead: false });
      }, { back: true });
      pen.fact("battery", { amps: `${pen.n(amps)} A`, volts: `${pen.n(volts)} V`, watts: `${pen.n(amps * volts)} W` });
    },
  };

  /* ---------- layers ---------- */

  kinds.layers = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const layers = list(s.layers);
      if (layers.length < 2) wrong('A drawing of layers needs at least 2 "layers".');
      for (const l of layers) if (l.size !== undefined && !(l.size > 0)) wrong(`The layer "${l.name ?? l.id}" has the size ${l.size}. It's how thick the layer is, so it has to be above 0.`);
      const sized = layers.filter((l) => l.size !== undefined);
      if (sized.length && sized.length < layers.length) wrong(`Some layers have a size and ${layers.filter((l) => l.size === undefined).map((l) => `"${l.name}"`).join(", ")} has none. Give every layer a size, or none.`);
      const sizeOf = (l) => l.size ?? 1;
      const total = layers.reduce((n, l) => n + sizeOf(l), 0);
      const most = Math.max(...all.map((x) => list(x.layers).reduce((n, l) => n + sizeOf(l), 0)));
      const unitOf = s.unit ? ` ${s.unit}` : "";
      const say = (l) => [l.name, l.size !== undefined && s.values !== false ? `${pen.n(l.size)}${unitOf}` : ""].filter(Boolean).join("\n");
      const tone = (i) => `t${(i % 6) + 1}`;
      if ((s.shape ?? "stack") === "ball") {
        if (list(s.marks).length) wrong('"marks" stand beside a stack, and this is a ball. Write "shape": "stack", or make the mark a layer.');
        // From the inside out. A half shows every layer and leaves the other side for the names.
        const R = Math.min(h / 2 - 16, w * 0.34) * (total / most);
        const c = [w * 0.36, h / 2];
        let r = R;
        const rings = [...layers].reverse().map((l) => { const outer = r; r -= (R * sizeOf(l)) / total; return { l, outer, inner: Math.max(0, r) }; });
        rings.forEach(({ l, outer, inner }, i) => {
          const id = l.id ?? `layer${layers.indexOf(l) + 1}`;
          const angle = 62 - (124 * i) / Math.max(1, rings.length - 1);
          pen.in(id, () => {
            pen.circle(c, outer, `fl ${tone(layers.length - 1 - i)}`, { ghost: i > 0, hole: inner > 1 ? inner : undefined });
            const p = at(c, (outer + inner) / 2, angle * (inner < 1 ? 0.2 : 1) * ((outer + inner) / 2 > R * 0.5 ? 0.75 : 1));
            const y = h * (0.1 + (0.8 * (i + 0.5)) / rings.length);
            const x = c[0] + R + 60;
            pen.dot(p, "ink", 4);
            pen.line([p, [x - 12, y]], "ink w1", { ghost: true });
            pen.label(say(l), { left: [x, y], on: true, cls: "left", wide: w - x - 8 });
          }, { of: l });
          pen.fact(id, { size: `${pen.n(sizeOf(l))}${unitOf}`, share: pen.percent((sizeOf(l) / total) * 100), from: `${pen.n(total * (1 - outer / R))}${unitOf}`, to: `${pen.n(total * (1 - inner / R))}${unitOf}` });
        });
        // A layer thinner than a line is still there.
        rings.forEach(({ l, outer, inner }) => { if (outer - inner < 3) pen.in(l.id ?? `layer${layers.indexOf(l) + 1}`, () => pen.circle(c, outer, "ln ink w2", { ghost: true }), { of: l }); });
        pen.fact("whole", { size: `${pen.n(total)}${unitOf}` });
        return;
      }
      const marksWide = Math.max(0, ...list(s.marks).map((m) => pen.size(m.name ?? "", "small", 210).w));
      const [x0, x1] = [marksWide ? marksWide + 50 : w * 0.12, w * 0.58];
      const tall = (h - 32) * (total / most);
      let y = h - 16 - tall;
      const rows = layers.map((l) => { const top = y; y += (tall * sizeOf(l)) / total; return { l, top, bottom: y }; });
      const names = rows.map(({ l, top, bottom }) => ({ want: (top + bottom) / 2, h: pen.size(say(l), "left").h + 10 }));
      const ys = spread(names, 4, h - 4);
      rows.forEach(({ l, top, bottom }, i) => {
        const id = l.id ?? `layer${i + 1}`;
        pen.in(id, () => {
          pen.area(rect(x0, top, x1 - x0, Math.max(bottom - top, 2)), tone(i));
          const m = (top + bottom) / 2;
          pen.line([[x1 + 4, m], [x1 + 44, ys[i]], [x1 + 62, ys[i]]], "ink w1", { ghost: true });
          pen.label(say(l), { left: [x1 + 72, ys[i]], on: true, cls: "left", wide: w - x1 - 80 });
        }, { of: l });
        const from = s.zero === "bottom" ? y - bottom : top - rows[0].top;
        pen.fact(id, { size: `${pen.n(sizeOf(l))}${unitOf}`, share: pen.percent((sizeOf(l) / total) * 100), from: `${pen.n((from / tall) * total)}${unitOf}`, to: `${pen.n(((from + bottom - top) / tall) * total)}${unitOf}` });
      });
      pen.fact("whole", { size: `${pen.n(total)}${unitOf}` });
      for (const [i, m] of list(s.marks).entries()) {
        const at0 = m.at / total;
        if (!(at0 >= 0 && at0 <= 1)) wrong(`"${m.name}" is at ${m.at}, and the layers go from 0 to ${pen.n(total)}.`);
        pen.in(m.id ?? `mark${i + 1}`, () => {
          const my = s.zero === "bottom" ? h - 16 - at0 * tall : h - 16 - tall + at0 * tall;
          pen.line([[x0 - 26, my], [x0 + 26, my]], "accent w3", { ghost: true });
          pen.label(m.name, { at: [x0 - 26, my], dir: [180], gap: 8, cls: "small", wide: 210 });
        }, { of: m });
      }
    },
  };
  /** Rows as near as possible to where they want to be, without touching. */
  function spread(items, lo, hi) {
    const ys = items.map((x) => x.want);
    const order = items.map((_, i) => i).sort((a, b) => ys[a] - ys[b]);
    for (let round = 0; round < 200; round++) {
      let moved = 0;
      for (let k = 1; k < order.length; k++) {
        const [a, b] = [order[k - 1], order[k]];
        const by = (items[a].h + items[b].h) / 2 - (ys[b] - ys[a]);
        if (by > 0.1) { ys[a] -= by / 2; ys[b] += by / 2; moved += by; }
      }
      for (const i of order) { const to = clamp(ys[i], lo + items[i].h / 2, Math.max(lo + items[i].h / 2, hi - items[i].h / 2)); moved += Math.abs(to - ys[i]); ys[i] = to; }
      if (moved < 0.2) break;
    }
    return ys;
  }

  /* ---------- what is inside what ---------- */

  /** What was worked out for the same things last time. A step is redrawn sixty times a second, and little of this changes. */
  const memory = new Map();
  function kept(of, work) {
    const key = JSON.stringify(of, (k, v) => (k === "steps" || k === "seen" ? undefined : v));
    if (!memory.has(key)) {
      if (memory.size > 60) memory.clear();
      memory.set(key, work());
    }
    return memory.get(key);
  }

  kinds.inside = {
    draw(pen, s) {
      const { w, h } = pen;
      const parts = list(s.parts);
      if (!s.body?.name || !parts.length) wrong('"inside" needs a body with a name and the parts that lie in it.');
      for (const p of parts) if (!((p.many ?? 1) >= 1 && (p.many ?? 1) <= 24)) wrong(`"${p.name ?? p.id}" is there ${p.many} times, and between 1 and 24 can be drawn. Draw a few, and say in a line how many there really are.`);
      const many = parts.reduce((n, p) => n + Math.round(p.many ?? 1), 0);
      if (parts.length > 14 || many > 80) wrong(`These are ${parts.length} kinds of parts and ${many} things to draw. 14 kinds and 80 things fit at most, and 4 to 8 kinds are easier to learn.`);
      const isBox = s.body.shape === "box";
      // As wide as the names on both sides leave it.
      const names = Math.max(...parts.map((p) => pen.size(p.name ?? "", "", 220).w), s.body.wall ? pen.size(s.body.wall, "left", 220).w : 0);
      const [cx, cy, rx] = [w / 2, h / 2, clamp(w / 2 - 66 - names, w * 0.2, Math.min(w * 0.3, h * 0.62))];
      const ry = Math.min(h / 2 - 20, rx * (isBox ? 1.15 : 1)); // never a tall egg: the parts are sized by its height
      const wall = isBox ? rounded(cx - rx, cy - ry, rx * 2, ry * 2, 46) : Array.from({ length: 73 }, (_, i) => [cx + rx * Math.cos((i * 5) * RAD), cy + ry * Math.sin((i * 5) * RAD)]);
      const SIZES = { large: 0.38, medium: 0.24, small: 0.14, tiny: 0.036 };
      // Each thing as a circle that holds it, the largest first, each where it has the most room.
      const discs = parts.flatMap((p, i) => Array.from({ length: Math.round(p.many ?? 1) }, (_, k) => ({ p, i, k, r: (SIZES[p.size ?? "medium"] ?? wrong(`"${p.name}" has the size "${p.size}". It can be large, medium, small or tiny.`)) * ry })))
        .sort((a, b) => b.r - a.r || a.i - b.i || a.k - b.k);
      const placed = kept(["parts", s, w, h, names], () => {
        const down = [];
        for (const d of discs) {
          let best = null;
          const holder = d.p.in ? down.find((x) => (x.p.id ?? x.p.name) === d.p.in) : null;
          if (d.p.in && !holder) wrong(`"${d.p.name}" is in "${d.p.in}", and no larger part is called that.`);
          for (let gx = -1; gx <= 1; gx += 0.05) for (let gy = -1; gy <= 1; gy += 0.05) {
            const p = holder ? [holder.c[0] + gx * holder.r, holder.c[1] + gy * holder.r] : [cx + gx * rx, cy + gy * ry];
            const toWall = holder ? holder.r * 0.86 - far(p, holder.c) : isBox ? Math.min(p[0] - cx + rx, cx + rx - p[0], p[1] - cy + ry, cy + ry - p[1]) : (1 - Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry)) * Math.min(rx, ry);
            const others = down.filter((x) => x !== holder && (holder || !x.p.in));
            const room = Math.min(toWall, ...others.map((x) => far(p, x.c) - x.r)) - d.r;
            if (room < 5) continue;
            const off = Math.hypot(gx, gy);
            const wish = d.p.where === "middle" ? -off * 90 : d.p.where === "edge" ? off * 60 - toWall * 0.4 : Math.min(room, 40) * 0.5 - Math.abs(off - 0.5) * 8 + 3 * Math.sin(d.i * 5 + d.k * 2.4 + gx * 7 + gy * 11);
            if (!best || wish > best.wish) best = { wish, c: p };
          }
          if (!best) wrong(`There isn't room in "${s.body.name}" for all of its parts. Make some smaller, or fewer.`);
          down.push({ ...d, c: best.c });
        }
        return down;
      });
      const down = placed.map((d) => ({ ...d, p: parts[d.i] }));
      pen.in("body", () => {
        pen.area(wall, "main tint", { soft: true });
        if (s.body.wall) pen.area(isBox ? rounded(cx - rx - 13, cy - ry - 13, rx * 2 + 26, ry * 2 + 26, 56) : wall.map((p) => add([cx, cy], sub(p, [cx, cy]), 1.045)), "main w2 none", { ghost: true });
        const wide = w / 2 - rx - 10;
        pen.label(s.body.name, { left: [8, 4 + pen.size(s.body.name, "strong left", wide).h / 2], on: true, cls: "strong left", wide });
      }, { back: true });
      if (s.body.wall) pen.in("wall", () => {
        const from = [cx + rx * (isBox ? 1 : 0.72) + 6, cy - ry * (isBox ? 0.86 : 0.72)];
        const wide = w / 2 - rx - 62;
        const y = 4 + pen.size(s.body.wall, "left", wide).h / 2;
        pen.line([from, [cx + rx + 36, y]], "ink w1", { ghost: true });
        pen.label(s.body.wall, { left: [cx + rx + 44, y], on: true, cls: "left", wide });
      });
      const tone = (i) => ["accent mid", "main mid", "quiet mid", "accent tint", "main full", "accent full"][i % 6];
      // The names stand in a column on either side, each level with its thing as far as the others let it.
      const named = parts.map((p, i) => {
        const own = down.filter((d) => d.i === i);
        const outer = own.reduce((a, b) => (Math.abs(b.c[0] - cx) > Math.abs(a.c[0] - cx) ? b : a));
        return { p, i, own, outer, right: outer.c[0] >= cx, nudge: 0, room: w / 2 - rx - 62 };
      });
      const topRight = s.body.wall ? pen.size(s.body.wall, "left", w / 2 - rx - 62).h + 8 : 4;
      const topLeft = pen.size(s.body.name, "strong left", w / 2 - rx - 10).h + 8;
      const lead = (x) => [add(x.outer.c, [x.right ? 1 : -1, 0], x.outer.r * 0.5), [x.right ? cx + rx + 36 : cx - rx - 36, x.y]];
      const cross = ([a, b], [c, d]) => { const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0; };
      const over = ([a, b], d) => { const t = clamp(((d.c[0] - a[0]) * (b[0] - a[0]) + (d.c[1] - a[1]) * (b[1] - a[1])) / (far(a, b) ** 2 || 1), 0, 1); return far(d.c, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) < d.r + 4; };
      const shown = named.filter((x) => !x.p.hidden && x.p.name);
      // How hard the names are to follow: a line over another part or another line is what confuses.
      const cost = () => {
        for (const right of [true, false]) {
          const column = shown.filter((x) => x.right === right);
          const ys = spread(column.map((x) => ({ want: x.outer.c[1] + x.nudge, h: pen.size(x.p.name, "", x.room).h + 14 })), right ? topRight : topLeft, h - 4);
          column.forEach((x, k) => (x.y = ys[k]));
        }
        const lines = shown.map(lead);
        const others = (x) => down.filter((d) => d.i !== x.i && d.p.in !== (x.p.id ?? x.p.name) && (d.p.id ?? d.p.name) !== x.p.in);
        return lines.reduce((sum, l, k) => sum + far(...l) / 100 + others(shown[k]).filter((d) => over(l, d)).length * 10 + lines.slice(k + 1).filter((o) => cross(l, o)).length * 14, 0)
          + Math.max(0, Math.abs(shown.filter((x) => x.right).length * 2 - shown.length) - 1) * 6;
      };
      const chosen = kept(["names", s, w, h, topRight, topLeft, shown.map((x) => pen.size(x.p.name, "", x.room))], () => {
        let least = cost();
        for (let round = 0; round < 3; round++) for (const x of shown) for (const outer of x.own.slice(0, 6)) for (const right of [true, false]) for (const nudge of [0, -70, 70, -150, 150]) {
          const was = [x.outer, x.right, x.nudge];
          [x.outer, x.right, x.nudge] = [outer, right, nudge];
          const now = cost();
          if (now < least - 0.01) least = now; else [x.outer, x.right, x.nudge] = was;
        }
        return shown.map((x) => [x.own.indexOf(x.outer), x.right, x.nudge]);
      });
      shown.forEach((x, i) => { [x.outer, x.right, x.nudge] = [x.own[chosen[i][0]], chosen[i][1], chosen[i][2]]; });
      cost();
      named.forEach(({ p, i, own, outer, right, room, y }) => pen.in(p.id ?? p.name, () => {
        for (const d of own) figure(pen, p.shape ?? "round", d.c, d.r, tone(i), d.k);
        if (!p.name) return;
        const x = right ? cx + rx + 44 : cx - rx - 44;
        const [from, to] = lead({ outer, right, y });
        pen.dot(from, "ink", 4);
        pen.line([from, to], "ink w1", { ghost: true });
        pen.label(p.name, { [right ? "left" : "right"]: [x, y], on: true, cls: right ? "left" : "right", wide: room });
      }, { of: p }));
    },
  };
  function rounded(x, y, w, h, r) {
    return [[x + r, y + r, 180], [x + w - r, y + r, 90], [x + w - r, y + h - r, 0], [x + r, y + h - r, -90]].flatMap(([cx, cy, a]) => g.arc([cx, cy], r, a, a - 90, 10));
  }
  /** The few shapes that things in a cell have. */
  function figure(pen, shape, c, r, cls, k) {
    const turn = (k * 67 + 20) % 180;
    const oval = (a, b, t = turn) => Array.from({ length: 37 }, (_, i) => add(add(c, way(t), a * Math.cos(i * 10 * RAD)), way(t + 90), b * Math.sin(i * 10 * RAD)));
    if (shape === "oval") return pen.area(oval(r, r * 0.58), cls, { ghost: r < 14 });
    if (shape === "bean") {
      pen.area(oval(r, r * 0.52), cls);
      const zig = Array.from({ length: 9 }, (_, i) => add(add(c, way(turn), r * (-0.72 + i * 0.18)), way(turn + 90), (i % 2 ? 1 : -1) * r * 0.24));
      return pen.line(zig, "ink w1", { ghost: true });
    }
    if (shape === "stack") {
      for (let i = -2; i <= 2; i++) pen.area(slab(add(c, [0, 1], i * r * 0.34), r * 1.7, r * 0.24), cls, { ghost: i !== 0 });
      return undefined;
    }
    if (shape === "folds") {
      for (let i = -2; i <= 2; i++) pen.line(Array.from({ length: 13 }, (_, j) => [c[0] + (j / 6 - 1) * r, c[1] + i * r * 0.32 + Math.sin(j * 0.9 + i) * r * 0.1]), cls.replace(/tint|mid|full/, "w3"), { ghost: i !== 0 });
      return undefined;
    }
    if (shape !== "round") wrong(`"${shape}" isn't a shape for a part. It can be round, oval, bean, stack or folds.`);
    return pen.circle(c, r, `fl ${cls}`, { ghost: r < 14 });
  }

  /* ---------- a cycle ---------- */

  kinds.cycle = {
    draw(pen, s) {
      const { w, h } = pen;
      const stages = list(s.stages);
      const n = stages.length;
      if (n < 3 || n > 8) wrong(`A cycle has 3 to 8 stages, and this one has ${n}.`);
      const boxes = stages.map((x) => pen.size([x.name, x.note].filter(Boolean).join("\n"), "", 210));
      const half = { w: Math.max(...boxes.map((b) => b.w)) / 2 + 22, h: Math.max(...boxes.map((b) => b.h)) / 2 + 16 };
      const [rx, ry] = [Math.min(w / 2 - half.w - 12, h * 0.78), h / 2 - half.h - 10];
      const p = (d) => [w / 2 + rx * Math.cos(d * RAD), h / 2 - ry * Math.sin(d * RAD)];
      const angle = (i) => 90 - (360 * i) / n;
      const hits = (q, c) => Math.abs(q[0] - c[0]) < half.w + 12 && Math.abs(q[1] - c[1]) < half.h + 12;
      stages.forEach((x, i) => {
        const j = (i + 1) % n;
        // The arrow runs along the ring, from the edge of one stage to the edge of the next.
        const way1 = Array.from({ length: 121 }, (_, k) => p(angle(i) - ((360 / n) * k) / 120)).filter((q) => !hits(q, p(angle(i))) && !hits(q, p(angle(j))));
        if (way1.length < 4) wrong("The stages stand too close for arrows between them. Use shorter names, or fewer stages.");
        pen.in(`${x.id ?? `stage${i + 1}`}.next`, () => {
          pen.line(way1, "quiet w3", { arrow: true });
          const q = way1[way1.length >> 1];
          pen.label(x.next, { at: q, dir: [g.deg(sub(q, [w / 2, h / 2])) + 180, g.deg(sub(q, [w / 2, h / 2]))], gap: 12, cls: "small", wide: 190 });
        }, { kind: "arrow", joins: [x.id ?? `stage${i + 1}`, stages[j].id ?? `stage${j + 1}`] });
      });
      stages.forEach((x, i) => pen.in(x.id ?? `stage${i + 1}`, () => {
        const c = p(angle(i));
        pen.area(rounded(c[0] - half.w, c[1] - half.h, half.w * 2, half.h * 2, 12), i === 0 && s.start !== false ? "accent tint" : "main tint", { solid: true });
        pen.label([x.name, x.note].filter(Boolean).join("\n"), { spots: [c], on: true, wide: 210 });
      }, { of: x }));
      if (s.middle) pen.in("middle", () => pen.label(s.middle, { spots: [[w / 2, h / 2]], cls: "strong", wide: Math.max(160, rx) }), { back: true });
    },
  };

})();
