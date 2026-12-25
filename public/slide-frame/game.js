// Runs the quizzes and games: pop_quiz and the game_… templates in lib/slide-kit/templates.ts. The model writes each card
// where it belongs. This takes the cards up, shuffles them, lets the student put them back, and judges each try.
// lib/validate.ts reads the same HTML in the same way, and refuses a game without exactly one right place for every card.
//
// One family, with one picture for each idea (games.css, docs/UI.md): bins on the floor to sort into, a path that lights up
// step by step, cables to plug in, word tiles that drop into a sheet of sentences, a drawing that wakes up name by name,
// large coloured answers, a stack of lines to pull the wrong one out of, and a scale to put a guess on. All of them stand on
// the same floor, and the floor says why a try didn't fit.
// What holds for all of them:
//   - While it's played, nothing changes its size or place but the thing in the hand. A card stays where it is in the
//     document and only moves by `translate`, and all cards and places are as big as the biggest card (see ghosts), so a
//     place doesn't tell which card it's for. All reasons lie on top of each other and take the room of the longest.
//   - Every try moves something and is answered at once: a card drops in, or it bounces off and falls back.
//   - At the end, the floor sinks and what they built grows into the room that it and the loose cards have left. Each piece
//     opens to say why it belongs there, in the largest type that fits (fitEnd). That's the page they keep.
//
// Loaded before runtime.js, which takes window.slideGame away before the slide's own HTML is read. runtime.js calls set()
// once, and settle() whenever it has fitted the slide. Every move goes out through `tell`.
// Games always move, whatever the computer's own setting for movement (user, Dec 17, 2026).
(() => {
  "use strict";

  const all = (selector, from) => [...from.querySelectorAll(selector)];
  const make = (tag, className, ...children) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.append(...children.filter(Boolean));
    return el;
  };
  const draw = (tag, attributes = {}, ...children) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    el.append(...children);
    return el;
  };
  const textOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  const later = (ms, step) => setTimeout(step, ms);
  const rectOf = (el) => el.getBoundingClientRect();
  const centre = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
  const px = ([x, y]) => `${x}px ${y}px`;
  const GLIDE = "cubic-bezier(0.3, 0.7, 0.2, 1)";

  /** The order on screen follows from the words, so the same slide always looks the same. Never the order it's written in. */
  function shuffled(list) {
    const salt = list.map((x) => x.says).join("|");
    const rank = ({ says }) => {
      let h = 2166136261;
      for (const c of says + salt) h = Math.imul(h ^ c.codePointAt(0), 16777619);
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      return (h ^ (h >>> 13)) >>> 0;
    };
    const out = list.map((x) => [rank(x), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
    if (out.length > 1 && out.every((x, i) => x === list[i])) out.push(out.shift());
    return out;
  }

  /** All these words on top of each other, unseen. Whatever holds them is as big as the biggest of them. */
  const ghosts = (words) => words.map((w) => {
    const ghost = w.cloneNode(true);
    ghost.className = "ghost";
    ghost.setAttribute("aria-hidden", "true");
    return ghost;
  });

  /** A button while it can be used, and nothing to press once it can't: runtime.js asks the role whether a tap is the slide's. */
  function usable(el, yes, byTab = true) {
    if (yes) {
      el.setAttribute("role", "button");
      el.tabIndex = byTab ? 0 : -1;
    } else {
      el.removeAttribute("role");
      el.removeAttribute("tabindex");
    }
  }

  /* ---------- reading the slide ---------- */

  /** Every item, with the <h3> before it. Its last <p> is the reason, and every <b> outside that is a card. */
  function readItems(body) {
    const items = [];
    let heading = null;
    for (const el of all("h3, li", body)) {
      if (el.tagName === "H3") heading = el;
      else if (!el.querySelector("h3") && !el.closest(".extra")) {
        const why = all("p", el).at(-1);
        items.push({ li: el, heading, why, words: all("b", el).filter((b) => !why?.contains(b)) });
      }
    }
    return items;
  }

  /** `words` is one of `among`, which are the words of all the cards that have to be as big as this one. */
  function newCard(words, why, among) {
    const says = textOf(words);
    const el = make("div", "card", ...ghosts(among.filter((w) => w !== words)), words);
    return { isCard: true, el, home: make("div", "home", el), says, why, tries: 0, place: null };
  }
  function newPlace(el, takes, name, more) {
    el.classList.add("place");
    if (name) el.setAttribute("aria-label", name);
    return { el, cells: [el], takes, cards: [], tries: 0, ...more };
  }
  const at = (el, column, row) => {
    el.style.gridArea = `${row} / ${column}`;
    return el;
  };
  /** Cards lie on the table a little crooked, as if someone had just put them down. */
  const TILTS = [-1.8, 1.3, -0.9, 2, -1.4, 0.8, 1.7, -2];
  const tossed = (cards) => shuffled(cards).map((c, i) => {
    c.el.style.setProperty("--tilt", `${TILTS[i % 8]}deg`);
    return c;
  });
  const tone = (i) => `tone-${(i % 5) + 1}`;

  /* ---------- how things move ---------- */

  /** How a card gets from where it lies to a place. Only a drawing that had to be scaled down has smaller places. */
  function wayTo(card, cell) {
    const [from, to] = [card.home, cell].map(rectOf);
    const [[x0, y0], [x1, y1]] = [from, to].map(centre);
    const ratio = to.width / from.width;
    return { translate: px([x1 - x0, y1 - y0]), scale: cell.closest(".flow") && ratio < 0.99 ? String(ratio) : "none" };
  }
  const offsetOf = (way) => way.translate.split(" ").map(parseFloat);

  /** Up in an arc and down into its place, which it hits a little flat. Says how long it takes until it hits. */
  function drop(card, cell, from, thrown, rest = "0deg") {
    const way = wayTo(card, cell);
    Object.assign(card.el.style, way);
    const to = offsetOf(way);
    const size = way.scale === "none" ? 1 : Number(way.scale);
    const top = thrown ? [(from[0] + to[0]) / 2, Math.min(from[1], to[1]) - 14] : [from[0] + (to[0] - from[0]) * 0.55, Math.min(from[1], to[1]) - 70];
    const turn = clamp((to[0] - from[0]) / 45, -11, 11);
    const duration = thrown ? 300 : 520;
    // On its way it's over other cards, and a tap there is meant for them.
    card.el.style.pointerEvents = "none";
    later(duration, () => (card.el.style.pointerEvents = ""));
    card.el.animate([
      { translate: px(from), scale: 1.08, zIndex: 3, easing: "cubic-bezier(0.2, 0.7, 0.4, 1)" },
      { translate: px(top), rotate: `${turn}deg`, scale: 1.08 * size, zIndex: 3, offset: 0.45, easing: "cubic-bezier(0.6, 0, 0.9, 0.6)" },
      { translate: way.translate, rotate: rest, scale: `${1.07 * size} ${0.88 * size}`, zIndex: 3, offset: 0.82, easing: "ease-out" },
      { translate: way.translate, rotate: rest, scale: size, zIndex: 3 },
    ], duration);
    return duration * 0.82;
  }
  /** It hits something at `hit`, bounces off, and falls back to where it lay. Says when it hits. */
  function knock(card, hit, from, thrown) {
    card.el.style.translate = "";
    const turn = hit[0] > 0 ? -16 : 16;
    const tilt = card.el.style.getPropertyValue("--tilt") || "0deg";
    const start = thrown ? 0 : 0.36;
    const duration = thrown ? 480 : 780;
    card.el.animate([
      ...(thrown ? [] : [{ translate: px(from), scale: 1.08, zIndex: 3, easing: "cubic-bezier(0.5, 0, 0.8, 0.5)" }]),
      { translate: px(hit), rotate: "0deg", scale: 1.08, zIndex: 3, offset: start, easing: "cubic-bezier(0.2, 0.6, 0.4, 1)" },
      { translate: px([hit[0] * 0.55, Math.min(0, hit[1]) - 46]), rotate: `${turn}deg`, scale: 1.05, zIndex: 3, offset: start + (1 - start) * 0.5, easing: "cubic-bezier(0.6, 0, 0.8, 0.6)" },
      { translate: "0 0", rotate: tilt, scale: "1.05 0.92", zIndex: 3, offset: start + (1 - start) * 0.88, easing: "ease-out" },
      { translate: "0 0", rotate: tilt, scale: 1, zIndex: 3 },
    ], duration);
    return duration * start;
  }
  const move = (els, frames, options) => {
    for (const el of [els].flat()) el.animate(frames.map((transform) => ({ transform })), { easing: "ease-in-out", ...options });
  };
  /** Something heavy has landed on it. */
  const give = (els, delay = 0, by = 9) => move(els, ["none", `translateY(${by}px)`, `translateY(${-by / 2}px)`, "none"], { duration: 300, delay });
  /** No. */
  const shake = (els, delay = 0, by = 14) => move(els, ["none", `translateX(${-by}px)`, `translateX(${by * 0.8}px)`, `translateX(${-by / 2}px)`, `translateX(${by * 0.3}px)`, "none"], { duration: 420, delay });
  /** One hop, for the wave that goes once through everything at the end. */
  const hop = (el, height, delay) => el.animate([
    { transform: "none", easing: "cubic-bezier(0.2, 0.7, 0.4, 1)" },
    { transform: `translateY(${-height}px)`, offset: 0.42, easing: "cubic-bezier(0.6, 0, 0.8, 0.5)" },
    { transform: "translateY(5px)", offset: 0.8 },
    { transform: "none" },
  ], { duration: 460, delay });

  /* ---------- the end: what they built opens up ---------- */

  /**
   * Every box goes from where it is to where `change` puts it, growing on the way, with its name in its corner. What is new
   * in it comes in once there is room.
   */
  function morph(boxes, change, { ms = 620, wait = () => 0 } = {}) {
    const frame = (el) => {
      const [x, y] = centre(rectOf(el));
      return { x: x - el.offsetWidth / 2, y: y - el.offsetHeight / 2, w: el.offsetWidth, h: el.offsetHeight };
    };
    const nameIn = (box) => box.querySelector(":scope > b:not(.ghost)");
    const ink = (name, box) => {
      const range = document.createRange();
      range.selectNodeContents(name);
      const [r, own] = [rectOf(range), rectOf(name)];
      const { fontSize, textAlign } = getComputedStyle(name);
      return { x: r.left - box.x, y: r.top - box.y, w: r.width, h: r.height, left: own.left - box.x, top: own.top - box.y, size: parseFloat(fontSize), centred: textAlign === "center" };
    };
    /** Where a name starts from: over its old self, and no higher than its old box, also when its lines break anew. */
    const start = ({ box, name: a }, { name: b }) => {
      const scale = Math.min(a.size / b.size, (box.h * 0.88) / b.h);
      const across = b.centred ? 0.5 : 0;
      return { scale, translate: px([a.x + across * a.w - b.left - scale * (b.x - b.left + across * b.w), a.y + a.h / 2 - b.top - scale * (b.y - b.top + b.h / 2)]) };
    };
    const look = () => boxes.map((el) => {
      const box = frame(el);
      const name = nameIn(el);
      return { box, name: name && ink(name, box) };
    });
    for (const el of boxes) for (const a of el.getAnimations()) a.finish();
    const was = look();
    change();
    const is = look();
    // The rows and the lines of a name are those of the end from the start, so a box on its way moves no other one and
    // breaks no line anew.
    const whole = Math.max(0, ...boxes.map((_, i) => wait(i))) + ms;
    const held = boxes.map((el) => {
      const name = nameIn(el);
      if (!name) return {};
      return { alignSelf: "start", marginTop: `${rectOf(name).top - rectOf(el).top - parseFloat(getComputedStyle(el).paddingTop)}px`, width: `${name.offsetWidth}px` };
    });
    const grids = new Set();
    for (const el of boxes) for (let up = el.parentElement; up && !up.matches(".board"); up = up.parentElement) if (getComputedStyle(up).display === "grid") grids.add(up);
    const rows = [...grids].map((el) => [el, getComputedStyle(el).gridTemplateRows]);
    for (const [el, gridTemplateRows] of rows) el.animate([{ gridTemplateRows }, { gridTemplateRows }], { duration: whole });
    boxes.forEach((el, i) => {
      const [a, b] = [was[i], is[i]];
      const options = { duration: ms, delay: wait(i), fill: "backwards", easing: GLIDE };
      el.animate([
        { translate: px([a.box.x - b.box.x, a.box.y - b.box.y]), width: `${a.box.w}px`, height: `${a.box.h}px`, minHeight: 0 },
        { translate: "0 0", width: `${b.box.w}px`, height: `${b.box.h}px`, minHeight: 0 },
      ], options);
      const name = nameIn(el);
      if (name && a.name) name.animate([{ ...held[i], transformOrigin: "0 0", ...start(a, b) }, { ...held[i], transformOrigin: "0 0", translate: "0 0", scale: 1 }], options);
      for (const p of all(":scope > .tell", el)) p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: wait(i) + ms * 0.6, fill: "backwards" });
    });
    return whole;
  }
  /** Comes in from a little below. */
  const rise = (el, delay = 0, by = 26) => el.animate([{ opacity: 0, translate: `0 ${by}px` }, { opacity: 1, translate: "0 0" }], { duration: 420, delay, fill: "backwards", easing: GLIDE });

  const tellOf = (why) => {
    const p = why?.cloneNode(true);
    if (p) p.className = "tell";
    return p;
  };
  /** The card stays in this place for good, and says why it belongs there. */
  function open({ el, why }, home) {
    for (const ghost of all(".ghost", el)) ghost.remove();
    Object.assign(el.style, { translate: "", scale: "" });
    el.classList.add("open");
    if (why) el.append(tellOf(why));
    home?.append(el);
  }
  /** Tells the columns at the end (games.css) how wide the longest word in these boxes is, in em, so that a side with a long word gets its room. */
  function roomFor(cloth, side, boxes) {
    const { paddingLeft, paddingRight } = getComputedStyle(boxes[0]);
    const longest = Math.max(...boxes.map((box) => {
      const words = box.querySelector("b") ?? box;
      return (SPARE * shortestWidth(words)) / parseFloat(getComputedStyle(words).fontSize);
    }));
    cloth.style.setProperty(side, `calc(${longest.toFixed(2)}em + ${Math.ceil(parseFloat(paddingLeft) + parseFloat(paddingRight))}px)`);
  }
  /** The largest type with which everything fits. With no room even for the smallest, the names stand alone. */
  function fitEnd(cloth, below = cloth) {
    plainWords(cloth);
    const fits = () => {
      const room = { ...rectOf(cloth).toJSON(), bottom: rectOf(below).bottom };
      const isIn = (a, b) => a.top >= b.top - 4 && a.bottom <= b.bottom + 4 && a.left >= b.left - 4 && a.right <= b.right + 4;
      return (below !== cloth || cloth.scrollHeight <= cloth.clientHeight + 4) && all(".card.open > b, .told b, .strip > b, .ask > h3, .plugs > b, .sockets > b, .tell, .sheet, .sheet > *, .told > h3", cloth).every((el) =>
        el.scrollWidth <= el.clientWidth + 2 && (!whole || hasMargin(el)) && isIn(rectOf(el), room) && isIn(rectOf(el), rectOf(el.parentElement)));
    };
    /** A long word that ends where its box ends looks as if it were cut off. */
    const hasMargin = (el) => {
      if (!el.matches(".card.open > b")) return true;
      const range = document.createRange();
      range.selectNodeContents(el);
      return rectOf(range).right <= rectOf(el).right - parseFloat(getComputedStyle(el).paddingRight) + 2;
    };
    let whole = true;
    const largest = (from, to) => {
      for (let size = from; size >= to; size *= 0.97) {
        cloth.style.setProperty("--end", size.toFixed(3));
        if (fits()) return true;
      }
      return false;
    };
    // Smaller type before a broken word, down to a size that still reads well.
    cloth.classList.add("whole-words");
    if (largest(1.45, 0.74)) return;
    cloth.classList.remove("whole-words");
    whole = false;
    if (!largest(1, 0.64)) cloth.classList.add("short");
  }

  /* ---------- the card games: what lies where, which place takes which cards, and what a try does ---------- */

  const GAMES = {
    /** A path across the slide with a stone for each step. Light runs along it as far as the steps are there without a hole. */
    game_order({ body, cloth, stage, close }) {
      const items = readItems(body);
      const words = items.map((i) => i.words[0]);
      const cards = items.map(({ why }, i) => newCard(words[i], why, words));
      const n = cards.length;
      const stones = cards.map((_, i) => {
        const stone = make("i", "stone");
        stone.dataset.n = i + 1;
        return stone;
      });
      const places = cards.map((c, i) => {
        const place = newPlace(at(make("div", "slot", ...ghosts(words), stones[i]), i + 1, 3), [c], String(i + 1), { tone: "tone-2" });
        for (const el of [place.el, c.el]) el.classList.add("tone-2");
        place.el.style.setProperty("--wave", i % 2 ? 1 : -1);
        return place;
      });
      const road = stage("road");
      const [edge, ground, marks, light] = ["edge", "ground", "marks", "light"].map((name) => draw("path", { class: name }));
      road.append(edge, ground, marks, light);

      let total = 0;
      /** How far along the path each stone lies. */
      let along = [];
      let reach = 0;
      const lightAt = (steps) => (steps === 0 ? 0 : steps === n ? total : along[steps - 1]);
      const steps = () => places.findIndex((p) => !p.cards.length);
      const inRow = () => (steps() < 0 ? n : steps());
      const time = () => (inRow() > reach ? clamp((lightAt(inRow()) - lightAt(reach)) * 0.75, 260, 1500) : 0);
      function settle() {
        const spots = stones.map((s) => centre(rectOf(s)));
        const way = [[-60, spots[0][1] + 40], ...spots, [1980, spots.at(-1)[1] - 40]];
        const d = way.slice(1).reduce((path, [x, y], i) => {
          const [x0, y0] = way[i];
          const bend = (x - x0) * 0.45;
          return `${path}C${x0 + bend} ${y0} ${x - bend} ${y} ${x} ${y}`;
        }, `M${way[0]}`);
        for (const path of road.children) path.setAttribute("d", d);
        total = light.getTotalLength();
        along = spots.map(([x]) => { // the path always goes to the right
          let [low, high] = [0, total];
          for (let i = 0; i < 16; i++) {
            const middle = (low + high) / 2;
            if (light.getPointAtLength(middle).x < x) low = middle;
            else high = middle;
          }
          return low;
        });
        light.style.strokeDasharray = `${total} ${total}`;
        light.style.strokeDashoffset = total - lightAt(reach);
      }
      function run() {
        const [from, to, ms] = [lightAt(reach), lightAt(inRow()), time()];
        if (!ms) return;
        light.animate([{ strokeDashoffset: total - from }, { strokeDashoffset: total - to }], { duration: ms });
        light.style.strokeDashoffset = total - to;
        for (let i = reach; i < inRow(); i++) later((ms * (along[i] - from)) / (to - from), () => {
          for (const el of [places[i].el, places[i].cards[0].el]) el.classList.add("lit");
          stones[i].animate([{ scale: 1 }, { scale: 1.28, offset: 0.4 }, { scale: 1 }], { duration: 340, easing: "ease-out" });
          hop(places[i].cards[0].el, 14, 0);
        });
        reach = inRow();
      }
      return {
        cards, places, settle, table: [...places.map((p) => p.el), ...tossed(cards).map((c, i) => at(c.home, i + 1, 1))],
        style: { "--n": n },
        land(card, place, from, thrown) {
          const hit = drop(card, place.el, from, thrown);
          give(stones[places.indexOf(place)], hit);
          later(hit, run);
          return hit + time();
        },
        refuse(card, place, from, thrown) {
          const [x, y] = offsetOf(wayTo(card, place.el));
          const hit = knock(card, thrown ? from : [x, y - card.el.offsetHeight * 0.3], from, thrown);
          shake([place.el], hit);
        },
        finish: () => later(260, () => morph(cards.map((c) => c.el), () => {
          cloth.classList.add("done");
          const high = rectOf(stones[0]).top;
          close();
          // The stones went down with the floor, and the road goes with them.
          settle();
          const by = high - rectOf(stones[0]).top;
          for (const el of [road, ...stones]) el.animate([{ translate: `0 ${by}px` }, { translate: "0 0" }], { duration: 620, easing: GLIDE });
          places.forEach((p, i) => {
            for (const ghost of all(".ghost", p.el)) ghost.remove();
            open(cards[i], p.el);
            cards[i].home.remove();
          });
          fitEnd(cloth);
          const tallest = Math.max(...cards.map((c) => c.el.offsetHeight));
          for (const c of cards) c.el.style.minHeight = `${tallest}px`;
        }, { wait: (i) => i * 110 })),
      };
    },

    /** Cards on the table, and under them a bin for each group. */
    game_sort({ body, cloth, squares, close }) {
      const items = readItems(body);
      const headings = all("h3", body);
      const words = items.map((i) => i.words[0]);
      const cards = items.map(({ why }, i) => newCard(words[i], why, words));
      const n = headings.length;
      const most = Math.max(...headings.map((h) => items.filter((i) => i.heading === h).length));
      const wide = n > 2 && most < 3 ? 1 : 2; // cards side by side in a bin
      const deep = Math.ceil(most / wide);
      const lying = Math.ceil(cards.length / (n * wide));
      const across = Math.ceil(cards.length / lying);

      /** Rows of cards, each row in the middle. In a bin they pile up from the bottom. */
      const rows = (els, across, className, inBin) => {
        els.forEach((el, i) => {
          const row = Math.floor(i / across);
          const missing = across - Math.min(across, els.length - row * across);
          el.style.gridColumn = `${1 + missing + 2 * (i % across)} / span 2`;
          el.style.gridRow = inBin ? deep - row : row + 1;
        });
        const box = make("div", className, ...els);
        box.style.setProperty("--halves", across * 2);
        return box;
      };
      const places = headings.map((h, i) => {
        const takes = cards.filter((_, j) => items[j].heading === h);
        const cells = takes.map(() => make("div", "cell", ...ghosts(words)));
        const inside = rows(cells, wide, "inside", true);
        const tray = make("div", "tray");
        const left = i * (wide + 3) + 1;
        tray.style.gridArea = `${lying + 2} / ${left} / -1 / span ${wide + 2}`;
        h.style.gridArea = `${lying + 2} / ${left} / auto / span ${wide + 2}`;
        inside.style.gridArea = `${lying + 3} / ${left + 1} / span ${deep} / span ${wide}`;
        for (const el of [tray, h]) el.classList.add(tone(i));
        return newPlace(tray, takes, textOf(h), { cells, inside, tone: tone(i), isTray: true, bin: [tray, h] });
      });
      const loose = rows(tossed(cards).map((c) => c.home), across, "lying");
      loose.style.gridArea = `1 / 1 / span ${lying} / -1`;

      const tracks = n * (wide + 3) - 1;
      const columns = Array(n).fill(`var(--pad) ${"minmax(0, 1fr) ".repeat(wide)}var(--pad)`).join(" var(--apart) ");
      const card = "minmax(min-content, var(--tall))";
      const binOf = (place) => [...place.bin, ...place.cards.map((c) => c.el)];
      const tilt = (c) => c.el.style.getPropertyValue("--tilt");
      return {
        cards, places, table: [...places.flatMap((p) => [p.el, p.bin[1], p.inside]), loose],
        style: {
          "grid-template": `repeat(${lying}, ${card}) minmax(0, 1fr) auto repeat(${deep}, ${card}) var(--lift) / ${columns}`,
          "--w": `calc((100% - ${2 * n} * var(--pad) - ${n - 1} * var(--apart) - ${tracks - 1} * var(--c)) / ${n * wide})`,
        },
        /** The bin under a card in the hand comes up a little. */
        over: (place) => { for (const p of places) for (const el of binOf(p)) el.classList.toggle("up", p === place); },
        land(c, place, from, thrown) {
          c.el.classList.add(place.tone);
          const hit = drop(c, place.cells[place.cards.length - 1], from, thrown, tilt(c));
          give(binOf(place), hit);
          return hit + 100;
        },
        refuse(c, place, from, thrown) {
          const [x, y] = offsetOf(wayTo(c, place.bin[1]));
          shake(binOf(place), knock(c, thrown ? from : [x, y - c.el.offsetHeight * 0.6], from, thrown));
        },
        /** Everything hops once, from the first bin to the last. Then the bins grow, and each card says why it's in there. */
        finish() {
          let k = 0;
          places.forEach((p, i) => {
            const start = i * 190;
            for (const el of p.bin) hop(el, 20, start);
            p.cards.forEach((c, j) => {
              hop(c.el, 46, start + 40 + j * 60);
              hop(squares[k], 16, 70 * k++);
            });
          });
          later(n * 190 + 460, () => morph([...places.flatMap((p) => p.bin), ...cards.map((c) => c.el)], () => {
            cloth.classList.add("done", n > 2 ? "narrow" : "roomy");
            close();
            plainWords(cloth);
            loose.remove();
            cloth.style.gridTemplate = `minmax(0, 1fr) auto auto var(--lift) / repeat(${n}, minmax(0, 1fr))`;
            places.forEach((p, i) => {
              p.el.style.gridArea = `2 / ${i + 1} / -1 / auto`;
              p.bin[1].style.gridArea = `2 / ${i + 1}`;
              p.inside.style.gridArea = `3 / ${i + 1}`;
              p.inside.replaceChildren();
              for (const c of p.takes) open(c, p.inside);
              const widest = Math.max(...p.takes.map(({ el }) => shortestWidth(el.querySelector("b"))));
              p.inside.style.setProperty("--names", (SPARE * widest) / parseFloat(getComputedStyle(p.inside).fontSize));
            });
            fitEnd(cloth);
          }));
        },
      };
    },

    /** On the left things with a cable, on the right the sockets. */
    game_match({ body, cloth, stage, close }) {
      const items = readItems(body);
      const [lefts, rights] = [0, 1].map((side) => items.map((i) => i.words[side]));
      const cards = items.map(({ why }, i) => newCard(rights[i], why, rights));
      const wires = cables(stage("cables", true));
      const places = items.map(({ why }, i) => {
        const { el, says } = newCard(lefts[i], why, lefts);
        const place = newPlace(at(el, 1, i + 1), [cards[i]], "", { says, why, tone: tone(i) });
        el.classList.add("plugs", tone(i));
        place.cable = wires.add(tone(i), () => portOf(place));
        return place;
      });
      for (const c of cards) c.el.classList.add("sockets");
      const portOf = (x) => {
        const r = rectOf(x.el);
        return [x.isCard ? r.left : r.right, (r.top + r.bottom) / 2];
      };
      /** A cable of no colour yet, when they start from the right. */
      let spare = null;
      const letGo = () => {
        spare?.remove();
        spare = null;
      };
      return {
        cards, places, wires: true, style: { "--rows": items.length },
        table: [...places.map((p) => p.el), ...shuffled(cards).map((c, i) => at(c.home, 3, i + 1))],
        settle: () => wires.follow(0),
        /** The plug follows the hand, and goes in front of a socket it's held near. Without a hand it hangs down. */
        pull(x, point, over) {
          if (x?.isCard && point) spare ??= wires.add("tone-0", () => portOf(x), -1);
          else letGo();
          const cable = x?.isCard ? spare : x?.cable;
          for (const p of places) if (p.cable !== cable && !p.cards.length) p.cable.rest();
          if (!cable) return;
          if (point && over) cable.near(() => portOf(over));
          else if (point) cable.hold(point);
          else cable.lift();
        },
        land(card, place) {
          letGo();
          place.cable.plug(() => portOf(card), () => {
            card.el.classList.add("live", place.tone);
            place.el.classList.add("live");
            move(card.el, ["none", "translateX(10px)", "translateX(-3px)", "none"], { duration: 300 });
            wires.follow(320);
          });
          return 420;
        },
        refuse(card, place) {
          letGo();
          place.cable.bump(() => portOf(card), () => {
            shake(card.el);
            wires.follow(420);
          });
        },
        /** The cables untangle: every card moves next to its partner, and beside each pair it says why. */
        finish() {
          for (const p of places) p.cable.sway();
          later(420, () => {
            const ms = morph([...places.map((p) => p.el), ...cards.map((c) => c.el)], () => {
              cloth.classList.add("done");
              close();
              cards.forEach((c, i) => {
                at(c.home, 3, i + 1);
                for (const el of [c.el, places[i].el]) for (const ghost of all(".ghost", el)) ghost.remove();
                if (c.why) cloth.append(at(tellOf(c.why), 4, i + 1));
              });
              plainWords(cloth);
              roomFor(cloth, "--left", places.map((p) => p.el));
              roomFor(cloth, "--right", cards.map((c) => c.el));
              fitEnd(cloth);
            }, { ms: 760, wait: (i) => (i % items.length) * 60 });
            wires.follow(ms + 60);
            all(".tell", cloth).forEach((p, i) => rise(p, ms * 0.7 + i * 90, 14));
          });
        },
      };
    },

    /** Word tiles, and a sheet of sentences with holes in it. */
    game_gap({ body, cloth, close }) {
      const items = readItems(body);
      const extras = all(".extra b", body);
      const words = [...items.map((i) => i.words[0]), ...extras];
      const gaps = items.map(({ words: [word] }) => {
        const gap = make("span", "hole", ...ghosts(words));
        const line = make("span", "together", gap);
        const [before, after] = [word.previousSibling, word.nextSibling];
        word.before(line);
        // A full stop or a bracket stays on the line of its gap.
        const mark = (node, pattern) => (node?.nodeType === Node.TEXT_NODE && pattern.exec(node.data)?.[0]) || "";
        const opening = mark(before, /[\p{Ps}\p{Pi}"'¿¡]+$/u);
        if (opening) line.prepend(before.splitText(before.length - opening.length));
        const closing = mark(after, /^[\p{Pe}\p{Pf}\p{Po}]+/u);
        if (closing) {
          after.splitText(closing.length);
          line.append(after);
        }
        return gap;
      });
      const cards = words.map((w) => newCard(w, null, words));
      // The hint is about the gap, because a word too many has no reason of its own.
      const places = items.map(({ why }, i) => newPlace(gaps[i], [cards[i]], String(i + 1), { why, tone: "tone-3" }));
      const sheet = make("div", "sheet", make("ul", "sentences", ...items.map((i) => i.li)));
      const loose = make("div", "tiles", ...tossed(cards).map((c) => c.home));
      const lineOf = (place) => items[places.indexOf(place)].li;
      return {
        cards, places, table: [loose, sheet],
        /** A few short sentences are written larger, as far as there is room. */
        settle() {
          for (const size of [1.5, 1.4, 1.3, 1.2, 1.1, 1]) {
            cloth.style.setProperty("--grow", size);
            if (cloth.scrollHeight <= cloth.clientHeight && all("li", sheet).every((li) => li.offsetHeight < parseFloat(getComputedStyle(li).lineHeight) * 1.9)) return;
          }
        },
        land(card, place, from, thrown) {
          card.el.classList.add("tone-3");
          const hit = drop(card, place.el, from, thrown);
          later(hit, () => give([lineOf(place), card.el], 0, 7)); // the line it falls into gives, and the tile with it
          return hit + 260;
        },
        refuse(card, place, from, thrown) {
          const [x, y] = offsetOf(wayTo(card, place.el));
          shake(place.el, knock(card, thrown ? from : [x, y - card.el.offsetHeight * 0.4], from, thrown), 9);
        },
        /** The words left over fall away, the sentences close up around theirs, and the sheet grows until it fills the slide. */
        finish() {
          for (const c of cards) if (!c.place) c.el.animate([{ opacity: 1 }, { opacity: 0, translate: "0 90px", rotate: "14deg" }], { duration: 360, easing: "ease-in", fill: "forwards" });
          places.forEach((p, i) => hop(p.cards[0].el, 16, 120 + i * 110));
          later(places.length * 110 + 480, () => {
            const list = sheet.firstChild;
            const look = () => ({ size: getComputedStyle(list).fontSize, gap: getComputedStyle(list).rowGap, height: `${sheet.offsetHeight}px`, bottom: rectOf(sheet).bottom, holes: places.map((p) => `${rectOf(p.el).width}px`) });
            const was = look();
            cloth.classList.add("done");
            close();
            loose.remove();
            places.forEach((p) => {
              for (const ghost of all(".ghost", p.el)) ghost.remove();
              open({ el: p.cards[0].el }, p.el);
            });
            fitEnd(cloth);
            const is = look();
            const options = { duration: 700, easing: GLIDE };
            sheet.animate([{ height: was.height, minHeight: 0, translate: `0 ${was.bottom - is.bottom}px` }, { height: is.height, minHeight: 0, translate: "0 0" }], options);
            list.animate([{ fontSize: was.size, rowGap: was.gap }, { fontSize: is.size, rowGap: is.gap }], options);
            places.forEach((p, i) => p.el.animate([{ width: was.holes[i] }, { width: is.holes[i] }], options));
          });
        },
      };
    },

    /** A drawing asleep, with its names on the floor. A box wakes up when its name lands, and current runs between the ones awake. */
    game_label({ body, cloth, squares }) {
      const flow = body.querySelector(".flow");
      const boxes = all(".box", flow);
      // An arrow may use a name in place of an id, and the names are about to leave their boxes.
      for (const li of all("[data-from]", flow)) for (const end of ["from", "to"]) {
        const id = (li.dataset[end] ?? "").trim();
        const i = boxes.some((b) => b.id === id) ? -1 : boxes.findIndex((b) => textOf(b.querySelector("b") ?? b).toLowerCase() === id.toLowerCase());
        if (i >= 0) li.dataset[end] = boxes[i].id ||= `box-${i}`;
      }
      const closed = boxes.filter((b) => b.querySelector("p"));
      const words = closed.map((b) => b.querySelector("b"));
      const holes = words.map((word) => {
        const hole = make("span", "hole", ...ghosts(words));
        word.before(hole);
        return hole;
      });
      const cards = words.map((w, i) => newCard(w, all("p", closed[i]).at(-1), words));
      const toneOf = (box) => (box.matches(".key") ? "tone-key" : box.matches(".accent") ? "tone-2" : box.matches(".plain") ? "tone-5" : "tone-1");
      for (const box of boxes) box.classList.add(toneOf(box));
      // A few boxes in a row would be a thin line across the slide, so they stand tall. With more on top of each other they
      // need the height for their words.
      const steps = new Map(boxes.map((b) => [b, 0])); // how far along the arrows
      const endOf = (li, end) => boxes.find((b) => b.id && b.id === li.dataset[end]?.trim());
      for (let i = 1; i < boxes.length; i++) for (const li of all("[data-from]", flow)) {
        const [from, to] = [endOf(li, "from"), endOf(li, "to")];
        if (from && to) steps.set(to, Math.max(steps.get(to), Math.min(boxes.length, steps.get(from) + 1)));
      }
      const side = Math.max(...boxes.map((b) => boxes.filter((x) => steps.get(x) === steps.get(b)).length));
      const lines = side * (new Set(steps.values()).size > 5 ? 2 : 1);
      flow.style.setProperty("--stand", `${{ 1: 5.4, 2: 3.4 }[lines] ?? 0}em`);
      const places = cards.map((c, i) => newPlace(holes[i], [c], String(i + 1), { tone: toneOf(closed[i]), box: closed[i] }));
      const loose = make("div", "tiles", ...tossed(cards).map((c) => c.home));
      const notes = make("div", "notes", ...cards.map((c, i) => {
        const note = make("div", `note ${places[i].tone}`, c.el.querySelector("b:not(.ghost)").cloneNode(true), tellOf(c.why));
        note.setAttribute("aria-hidden", "true");
        return note;
      }));
      notes.style.setProperty("--n", cards.length);

      const isAwake = (end) => {
        const part = flow.querySelector(`[id="${CSS.escape(end ?? "")}"]`);
        return !part || (part.matches(".box") ? part.matches(".awake") : all(".box", part).every((b) => b.matches(".awake")));
      };
      const arrows = all("[data-from]", flow);
      const current = new Map();
      /** Dots that run along an arrow a few times and stop: this leads to that. */
      function runs(path, delay = 0) {
        current.get(path)?.remove();
        const dots = draw("path", { class: "current", d: path.getAttribute("d") });
        path.after(dots);
        current.set(path, dots);
        dots.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -46 * 5 }], { duration: 2000, delay });
        dots.animate([{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 2000, delay }).finished.then(() => dots.remove(), () => {});
      }
      function wake(quiet) {
        const paths = all(":scope > .wires > path:not(.current)", flow);
        arrows.forEach((li, i) => {
          const on = isAwake(li.dataset.from?.trim()) && isAwake(li.dataset.to?.trim());
          const path = paths.length === arrows.length ? paths[i] : null;
          li.classList.toggle("asleep", !on);
          if (path && !quiet && on && path.matches(".asleep")) runs(path);
          path?.classList.toggle("asleep", !on);
        });
      }
      for (const box of boxes) box.classList.toggle("awake", !closed.includes(box));
      cards.forEach((c, i) => c.el.classList.toggle("for-key", places[i].tone === "tone-key"));
      const lower = make("div", "lower", loose, notes);
      return {
        cards, places, table: [flow, lower],
        settle() {
          cloth.closest("section").style.setProperty("--ground", `${lower.offsetHeight + 16}px`);
          // The names in the drawing shrink with it, and the cards beside it have to stay just as big.
          for (const [name, usual] of [["--k", "1"], ["--wide", "15em"]]) loose.style.setProperty(name, flow.style.getPropertyValue(name) || usual);
          wake(true);
        },
        land(card, place, from, thrown) {
          const hit = drop(card, place.el, from, thrown);
          later(hit, () => {
            place.box.classList.add("awake");
            place.box.animate([{ scale: 1 }, { scale: "1.09 1.12", offset: 0.35 }, { scale: "0.98" , offset: 0.7 }, { scale: 1 }], { duration: 380, easing: "ease-out" });
            card.el.animate([{ scale: 1 }, { scale: 1.09, offset: 0.35 }, { scale: 0.98, offset: 0.7 }, { scale: 1 }], { duration: 380, easing: "ease-out", composite: "accumulate" });
            wake();
          });
          return hit + 380;
        },
        refuse(card, place, from, thrown) {
          const [x, y] = offsetOf(wayTo(card, place.el));
          shake(place.box, knock(card, thrown ? from : [x, y + card.el.offsetHeight * 0.4], from, thrown), 10);
        },
        /** Everything is awake: the current runs through the whole drawing, and where a name lay it now says what the thing does. */
        finish() {
          boxes.forEach((b, i) => {
            const inside = places.find((p) => p.box === b)?.cards[0].el;
            for (const el of [b, inside].filter(Boolean)) hop(el, 16, i * 120);
          });
          places.forEach((_, i) => hop(squares[i], 16, 90 * i));
          for (const [i, path] of all(":scope > .wires > path:not(.current)", flow).entries()) runs(path, 100 + i * 120);
          cloth.classList.add("done");
          fitEnd(cloth, squares[0].closest(".foot"));
          places.forEach((p) => {
            const note = notes.children[cards.indexOf(p.cards[0])];
            note.removeAttribute("aria-hidden");
            rise(note, 300 + 120 * cards.indexOf(p.cards[0]));
          });
        },
      };
    },
  };

  /* ---------- cables ---------- */

  /**
   * Cables that hang and swing. Each goes from a port to a plug. The plug is pulled towards where it should be, and the
   * belly of the cable hangs from the two ends, so everything between is movement of its own. Nothing runs once they hang still.
   */
  function cables(svg) {
    const list = new Set();
    let awakeUntil = 0;
    let last = 0;
    let running = false;
    const PLUG = 64; // from where the cable goes in to the front of the plug
    const sagOf = (far) => clamp((far - 116) * 0.4, 0, 46);

    function add(toneName, from, side = 1) {
      const line = ["cable-edge", "cable-core"].map((name) => draw("path", { class: name }));
      const pins = draw("path", { class: "pins", d: "M-4 -10H16M-4 10H16" });
      const plug = draw("g", { class: "plug" }, pins, draw("path", { class: "shell", d: "M-64 -11H-50V-21Q-50 -25 -46 -25H-8Q0 -25 0 -17V17Q0 25 -8 25H-46Q-50 25 -50 21V11H-64Z" }), draw("path", { class: "grip", d: "M-36 -11V11M-25 -11V11" }));
      const el = draw("g", { class: toneName }, ...line, plug);
      svg.append(el);
      const hanging = () => {
        const [x, y] = from();
        return { x: x + side * 150, y: y + 30, angle: side * 13, k: 150, c: 13 };
      };
      const cable = { from, side, el, x: null, y: 0, angle: side * 15, vx: 0, vy: 0, va: 0, belly: 40, vb: 0, goal: hanging, arrive: null };
      const aim = (goal, arrive = null) => {
        cable.goal = goal;
        cable.arrive = arrive;
        follow(300);
      };
      Object.assign(cable, {
        rest: () => aim(hanging),
        lift: () => aim(() => { const [x, y] = from(); return { x: x + side * 140, y: y - 14, angle: side * -5, k: 260, c: 17 }; }),
        hold: ([x, y]) => aim(() => ({ x: x + side * 26, y, angle: clamp(cable.vy * 0.012, -18, 18) * side, k: 1500, c: 72 })),
        near: (port) => aim(() => { const [x, y] = port(); return { x: x - side * 40, y, angle: 0, k: 900, c: 52 }; }),
        plug(port, done) {
          aim(() => { const [x, y] = port(); return { x: x + side * 2, y, angle: 0, k: 1100, c: 56 }; }, done);
        },
        bump(port, done) {
          aim(() => { const [x, y] = port(); return { x: x - side * 6, y, angle: 0, k: 1300, c: 60 }; }, () => {
            Object.assign(cable, { vx: -side * 1500, vy: -260, va: -side * 160 });
            aim(hanging);
            done();
          });
        },
        sway: () => { cable.vb += 260; follow(300); },
        remove: () => { list.delete(cable); el.remove(); },
        draw() {
          if (cable.x === null) Object.assign(cable, { x: hanging().x, y: hanging().y });
          const [x0, y0] = from();
          const a = ((side > 0 ? 0 : 180) + cable.angle) * (Math.PI / 180);
          const [dx, dy] = [Math.cos(a), Math.sin(a)];
          const [x1, y1] = [cable.x - dx * PLUG, cable.y - dy * PLUG];
          const far = Math.hypot(x1 - x0, y1 - y0);
          const reach = clamp(far * 0.42, 14, 300);
          const d = `M${x0} ${y0}C${x0 + side * reach} ${y0 + cable.belly} ${x1 - dx * reach} ${y1 - dy * reach + cable.belly} ${x1} ${y1}`;
          for (const p of line) p.setAttribute("d", d);
          plug.setAttribute("transform", `translate(${cable.x} ${cable.y}) rotate(${(a * 180) / Math.PI})${side < 0 ? " scale(1 -1)" : ""}`);
        },
      });
      list.add(cable);
      if (awakeUntil) cable.draw();
      return cable;
    }

    function move(cable, dt) {
      const goal = cable.goal();
      cable.vx += (goal.k * (goal.x - cable.x) - goal.c * cable.vx) * dt;
      cable.vy += (goal.k * (goal.y - cable.y) - goal.c * cable.vy) * dt;
      cable.va += (170 * (goal.angle - cable.angle) - 15 * cable.va) * dt;
      cable.x += cable.vx * dt;
      cable.y += cable.vy * dt;
      cable.angle += cable.va * dt;
      const [x0, y0] = cable.from();
      const far = Math.hypot(cable.x - x0, cable.y - y0);
      const sag = sagOf(far);
      cable.vb += (110 * (sag - cable.belly) - 6.5 * cable.vb - cable.vy * 1.6) * dt;
      cable.belly += cable.vb * dt;
      if (cable.arrive && Math.hypot(goal.x - cable.x, goal.y - cable.y) < 7) {
        const { arrive } = cable;
        cable.arrive = null;
        arrive();
      }
      return Math.abs(cable.vx) + Math.abs(cable.vy) + Math.abs(cable.va) + Math.abs(cable.vb) > 3 || Math.hypot(goal.x - cable.x, goal.y - cable.y) > 0.5;
    }
    function tick(now) {
      let left = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      let busy = now < awakeUntil;
      while (left > 0) {
        const dt = Math.min(left, 1 / 240);
        for (const cable of [...list]) busy = move(cable, dt) || busy;
        left -= dt;
      }
      for (const cable of list) cable.draw();
      running = busy;
      if (busy) requestAnimationFrame(tick);
    }
    /** What the ports sit on is moving for this long, so the cables have to keep up. 0: draw them where they are now. */
    function follow(ms) {
      awakeUntil = Math.max(awakeUntil, performance.now() + ms);
      if (!ms) for (const cable of list) {
        const { x, y, angle } = cable.goal();
        if (!running) Object.assign(cable, { x, y, angle, vx: 0, vy: 0, va: 0, belly: sagOf(Math.hypot(x - cable.from()[0], y - cable.from()[1])) });
        cable.draw();
      }
      else if (!running) {
        running = true;
        last = performance.now();
        requestAnimationFrame(tick);
      }
    }
    return { add, follow };
  }

  /* ---------- the floor: why a try didn't fit, and the squares ---------- */

  function footer(total, reasons, takeaway) {
    const why = make("div", "why", ...reasons, takeaway);
    why.setAttribute("role", "status");
    const squares = Array.from({ length: total }, () => make("i"));
    const count = make("div", "count", ...squares);
    count.setAttribute("role", "img");
    const foot = {
      el: make("div", "foot", make("div", "said", why), count),
      squares,
      /** `right`: null for something that is neither, such as a guess that was far off. */
      say(reason, right = false) {
        for (const p of why.children) p.classList.toggle("on", p === reason);
        foot.el.classList.toggle("wrong", Boolean(reason) && right === false);
        foot.el.classList.toggle("good", Boolean(reason) && right === true);
      },
      /** `tone`: the colour of what the last card became a part of. */
      fill(got, tone) {
        squares.forEach((s, i) => s.classList.toggle("on", i < got));
        if (tone) squares[got - 1]?.classList.add(tone);
        count.setAttribute("aria-label", `${got} / ${total}`);
      },
      end: () => foot.say(takeaway, true),
      /** Nothing more to say or to count: the floor sinks to a strip, and what they built gets the room. */
      close() {
        if (takeaway) return;
        foot.say(null);
        const top = rectOf(foot.el).top;
        foot.el.classList.add("closed");
        const sunk = rectOf(foot.el).top - top;
        const options = { duration: 620, easing: GLIDE };
        foot.el.animate([{ translate: `0 ${-sunk}px` }, { translate: "0 0" }], { ...options, pseudoElement: "::before" });
        count.animate([{ translate: `0 ${-sunk}px`, opacity: 1 }, { translate: "0 0", opacity: 0 }], options);
      },
    };
    foot.fill(0);
    return foot;
  }

  /**
   * Where the columns have a fixed width, a word too long for its card makes the words on all cards a little smaller. A very
   * long one gets smaller still, alone, so the others stay easy to read.
   */
  function fitWords(cloth) {
    plainWords(cloth);
    const cards = all(".card", cloth);
    if (!cards.length) return;
    const ratios = cards.map((card) => {
      const words = card.querySelector("b:not(.ghost)");
      const { paddingLeft, paddingRight } = getComputedStyle(card);
      return (card.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)) / shortestWidth(words);
    });
    const smallest = 19 / parseFloat(getComputedStyle(cards[0].querySelector("b:not(.ghost)")).fontSize); // below this, a word breaks instead
    const size = Math.max(smallest, 0.64, Math.min(1, ...ratios) * 0.99);
    if (size < 0.99) cloth.style.setProperty("--words", size);
    cards.forEach((card, i) => {
      if (ratios[i] * 0.99 >= size) return;
      const word = card.querySelector("b:not(.ghost)").textContent;
      for (const el of all(".card b, b.ghost", cloth)) if (el.textContent === word) el.style.setProperty("--words", Math.max(smallest, ratios[i] * 0.99));
    });
  }
  /** How wide it is with every word on its own line. */
  /** Letters are rounded to whole pixels on many screens, so a word measured at one size can be a little wider at another. */
  const SPARE = 1.03;
  function shortestWidth(el) {
    el.style.width = "min-content";
    const width = el.offsetWidth;
    el.style.width = "";
    return width;
  }
  function plainWords(cloth) {
    for (const el of [cloth, ...all("b", cloth)]) el.style.removeProperty("--words");
  }

  /* ---------- playing a card game ---------- */

  function play({ cards, places, wires, after, settle, land, refuse, over: lift = () => {}, pull = () => {}, finish }, foot, tell) {
    const total = places.reduce((n, p) => n + p.takes.length, 0);
    const things = new Map([...cards, ...places].map((x) => [x.el, x]));
    const thingAt = (target) => things.get(target instanceof Element ? target.closest(".card, .place") : null);
    const cloth = foot.el.parentElement.querySelector(".cloth");
    let got = 0;
    let hand = null;

    // A tray takes cards until the end, also when it has all of its own: a full one would say where the rest don't go.
    const isOpen = (x) => got < total && (x.isCard ? !x.place : x.isTray || !x.cards.length);
    /** Can what's in the hand go there? In pairs, either side can be picked first. */
    const isTarget = (x) => Boolean(hand) && isOpen(x) && Boolean(x.isCard) !== Boolean(hand.isCard);
    const isLoose = (x) => isOpen(x) && (x.isCard || Boolean(wires));

    function refresh() {
      cloth.classList.toggle("holding", Boolean(hand));
      for (const x of things.values()) {
        const [loose, target] = [isLoose(x), isTarget(x)];
        usable(x.el, loose || target, !hand || hand === x || target);
        if (loose) x.el.setAttribute("aria-pressed", String(hand === x));
        else x.el.removeAttribute("aria-pressed");
        x.el.classList.toggle("loose", loose);
        x.el.classList.toggle("held", hand === x);
        x.el.classList.toggle("target", target);
        x.el.classList.toggle("in", x.isCard ? Boolean(x.place) : x.cards.length > 0);
      }
      after?.();
    }
    const take = (x) => {
      hand = x;
      pull(x, null, null);
      refresh();
    };

    /** `thrown`: the student let go of it over there, so it doesn't have to go there first. */
    function attempt(first, second, thrown = false) {
      const [card, place] = first.isCard ? [first, second] : [second, first];
      const right = place.takes.includes(card);
      // A pair is one item, whichever side they start with.
      const item = wires && first.isCard ? places.find((p) => p.takes.includes(card)) : first;
      const from = offHome(card);
      let ms = 0;
      item.tries++;
      hand = null;
      lift(null);
      for (const x of things.values()) x.el.classList.remove("missed");
      if (right) {
        got++;
        card.place = place;
        place.cards.push(card);
        ms = land(card, place, from, thrown);
        foot.say(null);
      } else {
        refuse(card, place, from, thrown);
        // The mark goes where the sentence is about: the card, or the gap it doesn't fit.
        (first.why ? first : place).el.classList.add("missed");
        foot.say(first.why ?? place.why);
      }
      foot.fill(got, right && place.tone);
      refresh();
      if (got === total) {
        document.activeElement?.blur();
        foot.end();
        for (const x of things.values()) if (!x.isCard) x.el.classList.remove("place"); // no longer a place to fill, but what's in it
        later(ms + 80, finish);
      }
      tell({ item: first.says.slice(0, 200), right, tries: item.tries, got, total, done: got === total });
      return right;
    }

    /** A tap, or Enter. With the keyboard, the focus goes where the next press is needed. */
    function press(x, byKey) {
      if (!x || !(isLoose(x) || isTarget(x))) return;
      const next = (wanted) => byKey && [...things.values()].find(wanted)?.el.focus();
      if (x === hand) return take(null);
      if (!isTarget(x)) {
        take(x);
        return next(isTarget);
      }
      const first = hand;
      if (attempt(first, x)) next((y) => isLoose(y) && Boolean(y.isCard) === Boolean(first.isCard));
      else if (byKey) first.el.focus();
    }

    /* the pointer */
    /** How far a card is from home right now. It can be caught on its way back. */
    const offHome = (x) => {
      if (wires) return [0, 0];
      // From middle to middle, because a card can be turned or bigger for the moment.
      const [a, b] = [x.home, x.el].map((el) => centre(rectOf(el)));
      return [b[0] - a[0], b[1] - a[1]];
    };
    let drag = null;
    function targetUnder(px, py) {
      const near = wires ? 64 : 20; // a plug is held in front of its socket, not on it
      const spots = [...things.values()].filter(isTarget).map((x) => ({ x, r: rectOf(x.el) }));
      const far = ({ r }) => Math.hypot(centre(r)[0] - px, centre(r)[1] - py);
      const under = spots.filter(({ r }) => px > r.left - near && px < r.right + near && py > r.top - 20 && py < r.bottom + 20).sort((a, b) => far(a) - far(b))[0];
      if (under || wires) return under?.x;
      // Held by its edge, the card can lie on the place while the pointer is still beside it.
      const c = rectOf(hand.el);
      const shared = ({ r }) => Math.max(0, Math.min(c.right, r.right) - Math.max(c.left, r.left)) * Math.max(0, Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top));
      const best = spots.sort((a, b) => shared(b) - shared(a))[0];
      return best && shared(best) > 0.35 * Math.min(c.width * c.height, best.r.width * best.r.height) ? best.x : undefined;
    }
    const mark = (over) => {
      for (const x of things.values()) x.el.classList.toggle("over", x === over);
      lift(over ?? null);
    };
    /** A card on the move leans back, as if it hung from the pointer. */
    function swing() {
      if (!drag?.moved || !drag.thing?.isCard) return;
      const { thing } = drag;
      drag.lean += (clamp(drag.speed * 1.3, -15, 15) - drag.lean) * 0.2;
      drag.speed *= 0.86;
      thing.el.style.rotate = `${drag.lean.toFixed(2)}deg`;
      requestAnimationFrame(swing);
    }
    function letGo() {
      const { thing } = drag;
      if (thing?.isCard) thing.el.style.rotate = "";
      drag = null;
      thing?.el.classList.remove("dragged");
      mark(null);
    }

    window.addEventListener("pointerdown", (e) => {
      if (!e.isTrusted || !e.isPrimary || e.button !== 0 || drag) return;
      const thing = thingAt(e.target);
      const loose = Boolean(thing) && isLoose(thing);
      drag = { thing, id: e.pointerId, x: e.clientX, y: e.clientY, off: loose ? offHome(thing) : [0, 0], moved: false, speed: 0, lean: 0, last: e.clientX };
      if (loose) thing.el.setPointerCapture(e.pointerId);
    });
    window.addEventListener("pointermove", (e) => {
      // With something picked up by a tap, the place under the pointer shows that it's ready, and a plug goes along.
      if (!drag && hand && e.pointerType === "mouse") {
        const over = targetUnder(e.clientX, e.clientY);
        mark(over);
        pull(hand, [e.clientX, e.clientY], over);
      }
      if (!drag || e.pointerId !== drag.id) return;
      const { thing } = drag;
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      const started = !drag.moved;
      drag.moved ||= Math.hypot(dx, dy) > 10;
      if (!drag.moved || !thing || !isLoose(thing)) return;
      if (e.pointerType === "mouse" && !(e.buttons & 1)) { // the button came up where we couldn't see it
        thing.el.style.translate = "";
        letGo();
        return take(null);
      }
      if (hand !== thing) take(thing);
      const over = targetUnder(e.clientX, e.clientY);
      if (wires) pull(thing, [e.clientX, e.clientY], over);
      else {
        for (const a of thing.el.getAnimations()) a.cancel();
        thing.el.classList.add("dragged");
        thing.el.style.translate = `${drag.off[0] + dx}px ${drag.off[1] + dy}px`;
        drag.speed = drag.speed * 0.6 + (e.clientX - drag.last) * 0.4;
        drag.last = e.clientX;
        if (started) requestAnimationFrame(swing);
      }
      mark(over);
    });
    window.addEventListener("pointerup", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { thing, moved } = drag;
      const target = moved && hand && hand === thing ? targetUnder(e.clientX, e.clientY) : null;
      letGo();
      if (!moved) {
        // Beside the cards, the hand lets go. A plug held in front of a socket goes into that one.
        const spot = thing && (isLoose(thing) || isTarget(thing)) ? thing : wires && hand && targetUnder(e.clientX, e.clientY);
        if (spot) press(spot, false);
        else if (hand) take(null);
      } else if (target) attempt(thing, target, true);
      else if (hand && hand === thing) {
        thing.el.style.translate = "";
        take(null);
      }
    });
    window.addEventListener("pointercancel", () => {
      if (!drag) return;
      if (drag.thing?.isCard && !drag.thing.place) drag.thing.el.style.translate = "";
      letGo();
      take(null);
    });

    /* the keyboard: Tab, Enter or Space, and Escape. The arrow keys belong to the deck */
    // On the document, because runtime.js takes a key listener on an element as: this element uses all keys itself.
    document.addEventListener("keydown", (e) => {
      if (!e.isTrusted || e.ctrlKey || e.metaKey || e.altKey) return;
      const x = e.target === document.activeElement ? thingAt(e.target) : null;
      if (e.key === "Escape" && hand) {
        e.preventDefault();
        const { el } = hand;
        take(null);
        el.focus();
      } else if ((e.key === "Enter" || e.key === " ") && x) {
        e.preventDefault();
        if (!e.repeat) press(x, true);
      }
    }, true);
    // What a screen reader sends in place of a key or a pointer.
    window.addEventListener("click", (e) => {
      if (e.isTrusted && e.detail === 0) press(thingAt(e.target), true);
    });

    refresh();
    return () => {
      settle?.();
      if (wires) return;
      for (const p of places) p.cards.forEach((c, i) => {
        if (c.el.matches(".open")) return;
        c.el.style.transition = "none";
        Object.assign(c.el.style, wayTo(c, p.cells[i]));
        void c.el.offsetWidth;
        c.el.style.transition = "";
      });
    };
  }

  /* ---------- the quiz ---------- */

  function readQuiz(body) {
    const questions = [];
    for (const { li, heading, why, words } of readItems(body)) {
      let q = questions.find((x) => x.heading === heading);
      if (!q) questions.push((q = { heading, options: [], tries: 0 }));
      q.options.push({ el: make("div", "card option", words[0]), says: textOf(words[0]), why, right: li.matches(".right"), tried: false });
    }
    return questions;
  }

  /** Large answers that stand on the floor. A wrong one sinks, the right one stands up, and the floor says why. */
  function playQuiz(questions, cloth, foot, tell) {
    const total = questions.length;
    const sets = questions.map((q) => {
      const set = make("div", "options", ...shuffled(q.options).map((o, i) => {
        o.el.classList.add(tone(i < 2 ? i : i + 1));
        return o.el;
      }));
      set.style.setProperty("--n", q.options.length);
      return set;
    });
    const next = make("button", "next");
    next.type = "button";
    next.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
    foot.el.firstChild.after(next);
    let now = 0;
    let got = 0;

    function refresh() {
      questions.forEach((q, i) => {
        q.heading.classList.toggle("on", i === now);
        sets[i].classList.toggle("on", i === now);
        sets[i].classList.toggle("solved", i < got);
        for (const o of q.options) usable(o.el, i === now && got === now);
      });
      next.classList.toggle("on", got > now && got < total);
      next.setAttribute("aria-label", `${now + 2} / ${total}`);
    }
    function choose(o, byKey) {
      const q = questions[now];
      if (!o || got > now) return;
      for (const x of q.options) x.el.classList.toggle("missed", x === o && !o.right);
      foot.say(o.why, o.right);
      if (!o.right) shake(o.el, 0, 16);
      if (o.tried) return; // reading it again isn't a new try
      o.tried = true;
      q.tries++;
      o.el.classList.add(o.right ? "in" : "tried");
      if (o.right) {
        o.el.animate([{ transform: "none" }, { transform: "translateY(10px) scale(1.02, 0.95)", offset: 0.22 }, { transform: "translateY(-34px)", offset: 0.55 }, { transform: "translateY(4px)", offset: 0.85 }, { transform: "none" }], { duration: 520, easing: "ease-out" });
        foot.fill(++got, "tone-3");
        hop(foot.squares[got - 1], 14, 180);
      }
      refresh();
      if (byKey && got > now) (got < total ? next : document.activeElement)[got < total ? "focus" : "blur"]();
      tell({ item: o.says.slice(0, 200), right: o.right, tries: q.tries, got, total, done: got === total });
      if (got === total) later(1300, finish);
    }
    const optionAt = (target) => questions[now].options.find((o) => target instanceof Element && o.el.contains(target));

    /** The answered question leaves to the left, and the next one comes in from the right. */
    function goOn(byKey) {
      if (got <= now || got === total) return;
      const gone = [questions[now].heading, ...sets[now].children];
      now++;
      foot.say(null);
      refresh();
      const come = [questions[now].heading, ...sets[now].children];
      gone.forEach((el, i) => el.animate([{ translate: "0 0", visibility: "visible", opacity: 1 }, { translate: "-1920px 0", visibility: "visible", opacity: 1 }], { duration: 420, delay: i * 30, easing: "cubic-bezier(0.6, 0, 0.8, 0.4)", fill: "backwards" }));
      come.forEach((el, i) => el.animate([{ translate: "1920px 0" }, { translate: "0 0" }], { duration: 560, delay: 140 + i * 60, easing: "cubic-bezier(0.2, 0.9, 0.3, 1.04)", fill: "backwards" }));
      if (byKey) sets[now].firstChild.focus();
    }
    /** All questions in one view, each with its answer and why. The last answer goes to its row from where it stands. */
    function finish() {
      const last = questions.at(-1).options.find((o) => o.right);
      const from = centre(rectOf(last.el));
      const size = rectOf(last.el).width;
      foot.say(null);
      const rows = questions.map((q) => {
        const right = q.options.find((o) => o.right);
        right.el.className = "card option in tone-3";
        return make("div", "told", q.heading, right.el, tellOf(right.why));
      });
      cloth.classList.add("done");
      foot.close();
      cloth.replaceChildren(...rows);
      for (const q of questions) q.heading.classList.add("on");
      roomFor(cloth, "--left", rows.map((r) => r.children[0]));
      roomFor(cloth, "--right", rows.map((r) => r.children[1]));
      fitEnd(cloth);
      rows.forEach((row, i) => {
        const [heading, card, why] = row.children;
        if (i < total - 1) return rise(row, 120 + i * 110);
        const [x, y] = centre(rectOf(card));
        card.animate([{ translate: px([from[0] - x, from[1] - y]), scale: size / rectOf(card).width }, { translate: "0 0", scale: 1 }], { duration: 680, easing: GLIDE });
        rise(why, 420); // its sentence comes in once the card is out of the way
        rise(heading, 260);
      });
    }

    next.addEventListener("click", (e) => goOn(e.detail === 0));
    window.addEventListener("click", (e) => {
      if (e.isTrusted && got < total) choose(optionAt(e.target), e.detail === 0);
    });
    document.addEventListener("keydown", (e) => {
      if (!e.isTrusted || e.ctrlKey || e.metaKey || e.altKey || (e.key !== "Enter" && e.key !== " ") || got === total) return;
      const o = optionAt(e.target);
      if (!o) return;
      e.preventDefault();
      if (!e.repeat) choose(o, true);
    }, true);

    refresh();
    return [make("div", "asked", ...questions.map((q) => q.heading)), make("div", "choices", ...sets)];
  }

  /* ---------- spot the mistake ---------- */

  /**
   * A stack of lines, one of them wrong. The wrong one can be pulled out: the wrong words are struck through and the right
   * ones drop in beside them. Any other line stays where it is, gets its tick, and the floor says why it holds.
   */
  function playSpot(body, cloth, tell) {
    const lines = readItems(body).map(({ li, why }, i) => {
      why?.remove();
      const [wrong, fixed] = ["del", "ins"].map((tag) => li.querySelector(tag));
      fixed?.remove();
      const number = make("i", "nr");
      number.dataset.n = i + 1;
      // The wrong words stay together on one line, as the right ones will.
      if (wrong && wrong.textContent.length < 18) for (const n of wrong.childNodes) if (n.data) n.data = n.data.replace(/ /g, "\u00a0");
      const words = make("b", "line", ...li.childNodes);
      return { el: make("div", "card strip", number, words), says: textOf(words), why, wrong, fixed, tried: false };
    });
    const answer = lines.find((l) => l.fixed && l.wrong);
    const foot = footer(1, lines.map((l) => l.why).filter(Boolean), null);
    // The right words stay out of sight and out of the lines, so that nothing gives them away. In the page all the same,
    // because runtime.js writes the formulas in them.
    const kept = make("div", "kept", answer?.fixed);
    foot.el.append(kept);
    cloth.append(...lines.map((l) => l.el));
    let tries = 0;
    let found = false;

    const refresh = () => { for (const l of lines) usable(l.el, !found); };
    function choose(line, byKey) {
      if (!line || found) return;
      for (const l of lines) l.el.classList.toggle("missed", l === line && l !== answer);
      foot.say(line.why, line === answer);
      if (line !== answer) shake(line.el, 0, 12);
      if (line.tried) return; // reading it again isn't a new try
      line.tried = true;
      tries++;
      found = line === answer;
      line.el.classList.add(found ? "found" : "tried");
      refresh();
      if (found) {
        if (byKey) document.activeElement?.blur();
        foot.fill(1, "tone-3");
        repair();
        later(2600, finish);
      }
      tell({ item: line.says.slice(0, 200), right: found, tries, got: found ? 1 : 0, total: 1, done: found });
    }
    function repair() {
      const { el, wrong, fixed } = answer;
      el.animate([{ transform: "translateX(-64px)" }, { transform: "translateX(14px)", offset: 0.55 }, { transform: "none" }], { duration: 460, easing: "ease-out" });
      later(380, () => wrong.classList.add("struck"));
      later(800, () => {
        const room = make("span", "room", fixed);
        wrong.after(" ", room);
        const width = room.offsetWidth;
        room.animate([{ width: 0 }, { width: `${width}px` }], { duration: 260, easing: GLIDE });
        fixed.animate([
          { translate: "0 -120px", rotate: "-7deg", opacity: 0, easing: "cubic-bezier(0.6, 0, 0.9, 0.6)" },
          { opacity: 1, offset: 0.25 },
          { translate: "0 0", rotate: "0deg", scale: "1.06 0.84", offset: 0.6, easing: "ease-out" },
          { translate: "0 -7px", scale: 1, offset: 0.8 },
          { translate: "0 0" },
        ], { duration: 520, delay: 60, fill: "backwards" });
        give(el, 380, 7);
      });
    }
    /** The lines make room, and beside each of them it says why it holds, or what was wrong with it. */
    function finish() {
      foot.say(null);
      const ms = morph(lines.map((l) => l.el), () => {
        cloth.classList.add("done");
        foot.close();
        lines.forEach((l, i) => {
          at(l.el, 1, i + 1);
          l.el.classList.remove("missed", "tried");
          if (l.why) cloth.append(at(tellOf(l.why), 2, i + 1));
        });
        fitEnd(cloth);
      }, { wait: (i) => i * 60 });
      all(".tell", cloth).forEach((p, i) => rise(p, ms * 0.6 + i * 90, 14));
    }
    const lineAt = (target) => lines.find((l) => target instanceof Element && l.el.contains(target));
    window.addEventListener("click", (e) => { if (e.isTrusted) choose(lineAt(e.target), e.detail === 0); });
    document.addEventListener("keydown", (e) => {
      if (!e.isTrusted || e.ctrlKey || e.metaKey || e.altKey || (e.key !== "Enter" && e.key !== " ") || found) return;
      const line = lineAt(e.target);
      if (!line) return;
      e.preventDefault();
      if (!e.repeat) choose(line, true);
    }, true);
    refresh();
    return {
      foot,
      /** As large as it fits, with the right words in it as well: nothing may have to shrink when they drop in. */
      settle() {
        if (found) return;
        if (answer) answer.wrong.after(" ", answer.fixed);
        for (const size of [1.4, 1.3, 1.2, 1.1, 1, 0.92, 0.84, 0.76]) {
          cloth.style.setProperty("--grow", size);
          if (cloth.scrollHeight <= cloth.clientHeight) break;
        }
        if (!answer) return;
        kept.append(answer.fixed);
        answer.wrong.nextSibling.remove(); // the space
      },
    };
  }

  /* ---------- guess first ---------- */

  /**
   * Writes a number the way the answer is written: "71 %" makes "43 %", "1,5 Mio." makes "2,2 Mio." and "1.5万" makes "2万".
   * The number in the answer is the value itself, or the value in thousands, percent, millions, 万 or 亿, so in powers of ten.
   */
  function likeThis(text, value, step, lang) {
    const signs = (tag) => {
      const parts = new Intl.NumberFormat(tag).formatToParts(-1234567.5);
      return Object.fromEntries(["group", "decimal"].map((type) => [type, parts.find((p) => p.type === type)?.value]));
    };
    const home = [lang, "en"].find((tag) => { try { return tag && signs(tag); } catch { return false; } });
    const reads = [...text.matchAll(/(?:(?<![\p{L}\p{N}])[-−])?\d(?:[\d.,'’\u00a0\u202f ]*\d)?/gu)].flatMap((m) => {
      const [token] = m;
      const marks = [...token.matchAll(/[.,]/g)].map(([c]) => c);
      const last = marks.at(-1);
      const grouped = (c) => new RegExp(`^\\d{1,3}(\\${c}\\d{3})+$`).test(token.replace(/^[-−]/, "").split(c === "." ? "," : ".")[0]);
      // "1.500" can mean two things, and then the value decides, or else the language. "1.5" can't, nor can "1.500,5".
      const decimals = !last ? [null] : new Set(marks).size > 1 ? [last] : marks.length > 1 ? [null] : grouped(last) ? [null, last] : [last];
      return decimals.map((decimal) => {
        const group = last && marks.find((c) => c !== decimal);
        const plain = token.replace("−", "-").replace(/[.,'’\s]/g, (c) => (c === decimal ? "." : ""));
        const power = value ? Math.log10(value / Number(plain) * (Number(plain) * value < 0 ? -1 : 1)) : Number(plain) ? NaN : 0;
        return { token, at: m.index, read: Number(plain), power, decimal, group: group ?? /\d(['’\s])\d/.exec(token)?.[1], athome: decimal === signs(home).decimal || (group ?? "") === signs(home).group };
      });
    }).filter((r) => Math.abs(r.power - Math.round(r.power)) < 1e-6);
    const best = reads.find((r) => Math.abs(r.power) < 1e-6) ?? reads.find((r) => r.athome) ?? reads[0];
    const unit = best && value ? value / best.read : 1; // "3 million" for 3000000
    const digits = clamp(Math.ceil(-Math.log10(step / Math.abs(unit)) - 1e-9), 0, 4);
    const comma = best?.decimal === "," || best?.group === ".";
    const point = best?.decimal === "." || best?.group === ",";
    const own = signs(home).decimal;
    const locale = comma && own !== "," ? "de" : point && own !== "." ? "en" : home;
    const minus = best?.token[0] === "-" ? "-" : "−";
    // "1914" is a year and "12400" was written without a mark, so the others have none either.
    const write = new Intl.NumberFormat(locale, { maximumFractionDigits: digits, useGrouping: !best || Math.abs(best.read) < 1000 || Boolean(best.group) });
    const say = (x) => write.formatToParts(x).map((p) => (p.type === "minusSign" ? minus : p.type === "group" && best?.group ? best.group : p.value)).join("");
    return (x) => (best ? text.slice(0, best.at) + say(x / unit) + text.slice(best.at + best.token.length) : say(x));
  }

  /** A scale for each question. The student puts a flag where they think the answer is, and then the answer runs up to its place. */
  function playGuess(body, cloth, tell) {
    const lang = body.closest("[lang]")?.lang;
    const total = all("li", body).length;
    const reasons = [];
    const kept = make("div", "kept");
    const NEAR = 0.1; // of the scale
    const asks = all("li", body).map((li) => {
      const [heading, answer, why] = ["h3", "data", "p"].map((tag) => all(tag, li).at(-1));
      const [low, high, value] = ["min", "max"].map((k) => Number(answer.dataset[k])).concat(Number(answer.getAttribute("value")));
      if (why) reasons.push(why);
      kept.append(answer);
      const rough = (high - low) / 100;
      const step = [1, 2, 5, 10].map((k) => k * 10 ** Math.floor(Math.log10(rough))).find((k) => k >= rough * 0.999);
      const write = likeThis(textOf(answer), value, step, lang);
      const slider = make("input", "slide");
      Object.assign(slider, { type: "range", min: low, max: high, step });
      slider.value = (low + high) / 2;
      slider.setAttribute("aria-label", textOf(heading));
      const mine = make("div", "flag mine", make("span", "", "?"));
      const bar = make("i", "bar");
      const track = make("div", "track", bar, slider, mine);
      const go = make("button", "next go");
      go.type = "button";
      go.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l5 5 9.5-11"/></svg>';
      go.setAttribute("aria-label", "OK");
      go.disabled = true;
      const scale = make("div", "scale", make("span", "end", write(low)), track, make("span", "end", write(high)), go);
      const el = make("div", "ask", heading, scale);
      const ask = { el, heading, scale, says: textOf(heading), why, answer, value, low, high, write, slider, mine, bar, track, go, guess: null };
      ask.part = (x) => clamp((x - low) / (high - low), 0, 1);
      mine.style.setProperty("--at", 0.5);
      return ask;
    });
    const foot = footer(total, reasons, null);
    foot.el.append(kept);
    cloth.append(...asks.map((a) => a.el));
    cloth.style.setProperty("--rows", total);
    let got = 0;

    function put(ask) {
      ask.guess = Number(ask.slider.value);
      const text = ask.write(ask.guess);
      ask.mine.firstChild.textContent = text;
      ask.slider.setAttribute("aria-valuetext", text);
      ask.mine.style.setProperty("--at", ask.part(ask.guess));
      ask.go.classList.add("on");
      ask.go.disabled = false;
    }
    function answer(ask) {
      if (ask.guess === null || ask.shown) return;
      ask.shown = true;
      const right = Math.abs(ask.guess - ask.value) <= NEAR * (ask.high - ask.low);
      const text = ask.write(ask.guess);
      document.activeElement?.blur();
      ask.slider.remove();
      ask.go.classList.remove("on");
      ask.el.classList.add("shown");
      ask.go.disabled = true;
      const to = ask.part(ask.value);
      const from = ask.part(clamp(0, ask.low, ask.high)); // a bar grows from nothing, and on some scales that's in the middle
      const real = make("div", "flag real", make("span", "", ask.write(ask.value)));
      ask.track.append(real);
      const ms = 500 + 900 * Math.abs(to - from);
      Object.assign(ask.bar.style, { left: `${Math.min(from, to) * 100}%`, width: `${Math.abs(to - from) * 100}%`, transformOrigin: to < from ? "right" : "left" });
      real.style.setProperty("--at", to);
      const easing = "cubic-bezier(0.35, 0, 0.25, 1)";
      ask.bar.animate([{ width: "0%", left: `${from * 100}%` }, { width: ask.bar.style.width, left: ask.bar.style.left }], { duration: ms, easing });
      const ride = real.animate([{ left: `${from * 100}%` }, { left: `${to * 100}%` }], { duration: ms, easing });
      const mark = ask.part(ask.guess);
      let passed = false;
      const run = () => {
        if (ride.playState === "finished") return;
        const p = from + (to - from) * (ride.effect.getComputedTiming().progress ?? 0);
        real.firstChild.textContent = ask.write(ask.low + p * (ask.high - ask.low));
        if (!passed && (p - mark) * (from - mark) < 0) {
          passed = true;
          hop(ask.mine, 16, 0);
        }
        requestAnimationFrame(run);
      };
      run();
      ride.finished.then(() => {
        real.firstChild.replaceChildren(...ask.answer.childNodes); // as it's written on the slide
        real.animate([{ scale: 1 }, { scale: 1.16, offset: 0.4 }, { scale: 1 }], { duration: 320, easing: "ease-out" });
        if (right) hop(ask.mine, 20, 60);
        foot.say(ask.why, right ? true : null);
        foot.fill(++got, right ? "tone-3" : "tone-2");
        const done = got === total;
        const question = ask.says.slice(0, 190 - text.length);
        tell({ item: `${question} → ${text}`, right, tries: 1, got, total, done });
        if (done) later(total > 1 ? 1900 : 0, finish);
      });
    }
    /** Every question keeps its scale with the guess and the answer on it, and under it says why. With one, the floor says it. */
    function finish() {
      if (total === 1) return cloth.classList.add("done", "only");
      const parts = asks.flatMap((a) => [a.heading, ...a.scale.children].filter((el) => el !== a.go));
      const was = parts.map(rectOf);
      cloth.classList.add("done");
      foot.close();
      const tells = asks.map((a) => {
        const p = tellOf(a.why);
        if (p) a.heading.after(p);
        return p;
      });
      fitEnd(cloth);
      parts.forEach((el, i) => {
        const [a, b] = [was[i], rectOf(el)];
        // The scale gets shorter on its way, and what stands on it keeps its place on it.
        const wide = (r) => (el.matches(".track") ? { width: `${r.width}px` } : {});
        el.animate([{ translate: px([a.left - b.left, a.top - b.top]), ...wide(a) }, { translate: "0 0", ...wide(b) }], { duration: 680, easing: GLIDE });
      });
      tells.filter(Boolean).forEach((p, i) => rise(p, 420 + i * 110, 14));
    }
    for (const ask of asks) {
      ask.slider.addEventListener("input", () => put(ask));
      // A tap on the very middle changes nothing, and is a guess all the same.
      ask.slider.addEventListener("pointerup", (e) => { if (e.isTrusted && ask.guess === null) put(ask); });
      ask.go.addEventListener("click", () => answer(ask));
    }
    // Enter takes the flag as it stands: the first time it says what that is. The arrow keys are the slider's while it has the focus.
    document.addEventListener("keydown", (e) => {
      const ask = asks.find((a) => a.slider === e.target);
      if (!ask || !e.isTrusted || e.ctrlKey || e.metaKey || e.altKey || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      if (e.repeat) return;
      if (ask.guess === null) put(ask);
      else answer(ask);
    }, true);
    return { foot };
  }

  /* ---------- the way in ---------- */

  let settle = null;

  function set(section, tell) {
    const body = section?.querySelector(":scope > .body");
    if (!body) return;
    const takeaway = body.querySelector(".takeaway");
    takeaway?.remove();
    const cloth = make("div", "cloth");
    /** A sheet over the whole slide to draw on, in the slide's own pixels: under the cards, or over them. */
    const stage = (name, over) => {
      const el = draw("svg", { class: `stage ${name}${over ? " over" : ""}`, viewBox: "0 0 1920 1080", "aria-hidden": "true" });
      section.append(el);
      return el;
    };
    const build = Object.keys(GAMES).find((name) => section.matches(`.${name}`));
    if (build) {
      const reasons = all("p", body);
      const squares = [];
      const game = GAMES[build]({ body, cloth, stage, squares, close: () => foot.close() });
      const total = game.places.reduce((n, p) => n + p.takes.length, 0);
      const foot = footer(total, [...new Set([...game.cards, ...game.places].map((x) => x.why))].filter((p) => reasons.includes(p)), takeaway);
      squares.push(...foot.squares);
      cloth.append(...game.table);
      for (const [name, value] of Object.entries(game.style ?? {})) cloth.style.setProperty(name, value);
      body.replaceChildren(make("div", "board", cloth), foot.el);
      const places = play(game, foot, tell);
      settle = () => {
        if (game.style) fitWords(cloth);
        places();
      };
    } else if (section.matches(".pop_quiz")) {
      const questions = readQuiz(body);
      const foot = footer(questions.length, questions.flatMap((q) => q.options.map((o) => o.why)), null);
      cloth.append(...playQuiz(questions, cloth, foot, tell));
      body.replaceChildren(make("div", "board", cloth), foot.el);
      settle = () => { if (!cloth.matches(".done")) fitWords(cloth); };
    } else if (section.matches(".game_spot, .game_guess")) {
      const game = (section.matches(".game_spot") ? playSpot : playGuess)(body, cloth, tell);
      body.replaceChildren(make("div", "board", cloth), game.foot.el);
      settle = game.settle ?? null;
    }
  }

  window.slideGame = { set, settle: () => settle?.() };
})();
