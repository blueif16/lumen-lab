// Runs the quizzes and card games: pop_quiz and the five game_… templates in lib/slide-kit/templates.ts. The model writes
// each card where it belongs. This takes the cards up, shuffles them, lets the student put them back, and judges each try.
// lib/validate.ts reads the same HTML in the same way, and refuses a game without exactly one right place for every card.
//
// All six have one layout: the board on the left, the loose cards on the right, and below them the reason for a wrong try
// and a row of squares that fill in. Nothing changes its size or place while they play:
//   - a card stays where it is in the document and only moves by `translate`, so nothing is ever laid out again
//   - all cards and all places are as big as the biggest card (see ghosts), so a place doesn't tell which card it's for
//   - all reasons lie on top of each other and take the room of the longest, and so do all questions of a quiz
//
// Loaded before runtime.js, which takes window.slideGame away before the slide's own HTML is read. runtime.js calls set()
// once, and settle() whenever it has fitted the slide. Every move goes out through `tell`.
(() => {
  "use strict";

  const all = (selector, from) => [...from.querySelectorAll(selector)];
  const make = (tag, className, ...children) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.append(...children.filter(Boolean));
    return el;
  };
  const textOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
  const still = matchMedia("(prefers-reduced-motion: reduce)");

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

  /* ---------- the five card games: what lies where, and which place takes which cards ---------- */

  const GAMES = {
    game_order(body) {
      const items = readItems(body);
      const words = items.map((i) => i.words[0]);
      const cards = items.map(({ why }, i) => newCard(words[i], why, words));
      const places = cards.map((c, i) => newPlace(at(make("div", "", ...ghosts(words)), 1, i + 1), [c], String(i + 1)));
      const links = places.slice(1).map((_, i) => at(make("span", "link"), 1, i + 2));
      return {
        cards, places, rows: cards.length,
        table: [...places.map((p) => p.el), ...links, ...shuffled(cards).map((c, i) => at(c.home, 3, i + 1))],
        after: () => links.forEach((l, i) => l.classList.toggle("on", Boolean(places[i].cards[0] && places[i + 1].cards[0]))),
      };
    },

    game_sort(body) {
      const items = readItems(body);
      const headings = all("h3", body);
      const words = items.map((i) => i.words[0]);
      const cards = items.map(({ why }, i) => newCard(words[i], why, words));
      const rows = Math.max(...headings.map((h) => items.filter((i) => i.heading === h).length), Math.ceil(cards.length / 2));
      const places = headings.map((h, i) => {
        const takes = cards.filter((_, j) => items[j].heading === h);
        const cells = takes.map((_, row) => at(make("div", "cell", ...ghosts(words)), i + 1, row + 2));
        const tray = make("div", "tray");
        tray.style.gridArea = `1 / ${i + 1} / span ${rows + 1}`;
        return newPlace(tray, takes, textOf(h), { cells, isTray: true });
      });
      const n = headings.length;
      const loose = shuffled(cards).map((c, i) => at(c.home, n + 2 + (i % 2), Math.floor(i / 2) + 2));
      return { cards, places, rows: rows + 0.7, groups: n, table: [...places.flatMap((p, i) => [p.el, at(headings[i], i + 1, 1), ...p.cells]), ...loose] };
    },

    /** The left cards are the places. Nothing moves here: a pair gets a line. */
    game_match(body) {
      const items = readItems(body);
      const [lefts, rights] = [0, 1].map((side) => items.map((i) => i.words[side]));
      const cards = items.map(({ why }, i) => newCard(rights[i], why, rights));
      const places = items.map(({ why }, i) => {
        const { el, says } = newCard(lefts[i], why, lefts);
        return newPlace(at(el, 1, i + 1), [cards[i]], "", { says, why });
      });
      const wires = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      wires.setAttribute("class", "wires");
      wires.setAttribute("aria-hidden", "true");
      return { cards, places, wires, rows: cards.length, table: [wires, ...places.map((p) => p.el), ...shuffled(cards).map((c, i) => at(c.home, 3, i + 1))] };
    },

    game_gap(body) {
      const items = readItems(body);
      const words = [...items.map((i) => i.words[0]), ...all(".extra b", body)];
      const gaps = items.map(({ words: [word] }) => {
        const gap = make("span", "", ...ghosts(words));
        word.before(gap);
        return gap;
      });
      const cards = words.map((w) => newCard(w, null, words));
      // The hint is about the gap, because a word too many has no reason of its own.
      const places = items.map(({ why }, i) => newPlace(gaps[i], [cards[i]], String(i + 1), { why }));
      return { cards, places, table: [make("ul", "sentences", ...items.map((i) => i.li)), make("div", "loose", ...shuffled(cards).map((c) => c.home))] };
    },

    game_label(body) {
      const flow = body.querySelector(".flow");
      const boxes = all(".box", flow);
      // An arrow may use a name in place of an id, and the names are about to leave their boxes.
      for (const li of all("[data-from]", flow)) for (const end of ["from", "to"]) {
        const id = (li.dataset[end] ?? "").trim();
        const i = boxes.some((b) => b.id === id) ? -1 : boxes.findIndex((b) => textOf(b.querySelector("b") ?? b).toLowerCase() === id.toLowerCase());
        if (i >= 0) li.dataset[end] = boxes[i].id ||= `box-${i}`;
      }
      const open = boxes.filter((b) => b.querySelector("p"));
      const words = open.map((b) => b.querySelector("b"));
      const gaps = words.map((word) => {
        const gap = make("span", "", ...ghosts(words));
        word.before(gap);
        return gap;
      });
      const cards = words.map((w, i) => newCard(w, all("p", open[i]).at(-1), words));
      const places = cards.map((c, i) => newPlace(gaps[i], [c], String(i + 1)));
      const loose = make("div", "loose", ...shuffled(cards).map((c) => c.home));
      return {
        cards, places, table: [flow, loose],
        after: () => open.forEach((b, i) => cards[i].el.classList.toggle("on-key", b.matches(".key") && Boolean(cards[i].place))),
        // The names in the drawing shrink with it, and the cards beside it have to stay just as big.
        settle: () => loose.style.setProperty("--k", flow.style.getPropertyValue("--k") || 1),
      };
    },
  };

  /* ---------- below the board: the reason, and the squares ---------- */

  function footer(total, reasons, takeaway) {
    const why = make("div", "why", ...reasons, takeaway);
    why.setAttribute("role", "status");
    const squares = Array.from({ length: total }, () => make("i"));
    const count = make("div", "count", ...squares);
    count.setAttribute("role", "img");
    const foot = {
      el: make("div", "foot", make("div", "said", why), count),
      say: (reason) => { for (const p of why.children) p.classList.toggle("on", p === reason); },
      fill(got) {
        squares.forEach((s, i) => s.classList.toggle("on", i < got));
        count.setAttribute("aria-label", `${got} / ${total}`);
      },
      end: () => foot.say(takeaway),
    };
    foot.fill(0);
    return foot;
  }

  /** Where the columns have a fixed width, a word too long for its card makes the words on all cards a little smaller. */
  function fitWords(cloth) {
    cloth.style.removeProperty("--words");
    const all = [...cloth.querySelectorAll(".card")];
    const ratios = all.map((card) => {
      const words = card.querySelector("b:not(.ghost)");
      const { paddingLeft, paddingRight } = getComputedStyle(card);
      words.style.width = "min-content"; // as wide as its longest word
      const ratio = (card.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)) / words.offsetWidth;
      words.style.width = "";
      return ratio;
    });
    const smallest = 18 / parseFloat(getComputedStyle(all[0]).fontSize); // below this, a word breaks instead
    const size = Math.max(smallest, Math.min(1, ...ratios) * 0.99);
    if (size < 0.99) cloth.style.setProperty("--words", size);
  }

  /* ---------- playing a card game ---------- */

  const centre = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
  /** How a card gets from where it lies to a place. Only a drawing that had to be scaled down has smaller places. */
  function wayTo(card, cell) {
    const [from, to] = [card.home, cell].map((el) => el.getBoundingClientRect());
    const [[x0, y0], [x1, y1]] = [from, to].map(centre);
    const ratio = to.width / from.width;
    return { translate: `${x1 - x0}px ${y1 - y0}px`, scale: card.home.closest(".cloth").querySelector(".flow") && ratio < 0.99 ? String(ratio) : "none" };
  }

  function play({ cards, places, wires, after, settle }, foot, tell) {
    const total = places.reduce((n, p) => n + p.takes.length, 0);
    const things = new Map([...cards, ...places].map((x) => [x.el, x]));
    const thingAt = (target) => things.get(target instanceof Element ? target.closest(".card, .place") : null);
    let got = 0;
    let hand = null;

    // A tray takes cards until the end, also when it has all of its own: a full one would say where the rest don't go.
    const isOpen = (x) => got < total && (x.isCard ? !x.place : x.isTray || !x.cards.length);
    /** Can what's in the hand go there? In pairs, either side can be picked first. */
    const isTarget = (x) => Boolean(hand) && isOpen(x) && Boolean(x.isCard) !== Boolean(hand.isCard);
    const isLoose = (x) => isOpen(x) && (x.isCard || Boolean(wires));

    function refresh() {
      cards[0].el.closest(".cloth")?.classList.toggle("holding", Boolean(hand));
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
      refresh();
    };

    /* a line between a pair */
    const path = (className) => {
      const line = document.createElementNS("http://www.w3.org/2000/svg", "g");
      for (const name of ["line-around", className]) {
        const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        p.setAttribute("class", name);
        line.append(p);
      }
      wires.append(line);
      return line;
    };
    function draw(line, x, to) {
      const o = wires.getBoundingClientRect();
      const edge = (y) => {
        const r = y.el.getBoundingClientRect();
        return [(y.isCard ? r.left : r.right) - o.left, (r.top + r.bottom) / 2 - o.top];
      };
      const [x0, y0] = edge(x);
      const [x1, y1] = Array.isArray(to) ? [to[0] - o.left, to[1] - o.top] : edge(to);
      for (const p of line.children) p.setAttribute("d", `M${x0} ${y0}C${(x0 + x1) / 2} ${y0} ${(x0 + x1) / 2} ${y1} ${x1} ${y1}`);
    }

    function lay(card, place) {
      if (wires) {
        place.line = path("line-primary");
        draw(place.line, place, card);
        return;
      }
      Object.assign(card.el.style, wayTo(card, place.cells[place.cards.length - 1]));
    }
    /** `thrown`: the student let go of it over there, so it doesn't have to go there first. */
    function sendBack(card, place, thrown) {
      card.el.style.translate = "";
      if (wires) {
        const line = path("line-accent");
        draw(line, place, card);
        line.animate([{ opacity: 1, offset: 0.6 }, { opacity: 0 }], 700).onfinish = () => line.remove();
      } else if (!thrown && !still.matches) {
        const there = { translate: wayTo(card, place.cells[place.cards.length] ?? place.el).translate, zIndex: 3 };
        const here = { translate: "0 0", zIndex: 3 };
        card.el.animate([{ ...here, easing: "ease-out" }, { ...there, offset: 0.4 }, { ...there, offset: 0.6, easing: "ease-in-out" }, here], 560);
      }
    }

    function attempt(first, second, thrown = false) {
      const [card, place] = first.isCard ? [first, second] : [second, first];
      const right = place.takes.includes(card);
      // A pair is one item, whichever side they start with.
      const item = wires && first.isCard ? places.find((p) => p.takes.includes(card)) : first;
      item.tries++;
      hand = null;
      for (const x of things.values()) x.el.classList.remove("missed");
      if (right) {
        got++;
        card.place = place;
        place.cards.push(card);
        lay(card, place);
        foot.say(null);
      } else {
        sendBack(card, place, thrown);
        // The mark goes where the sentence is about: the card, or the gap it doesn't fit.
        (first.why ? first : place).el.classList.add("missed");
        foot.say(first.why ?? place.why);
      }
      foot.fill(got);
      refresh();
      if (got === total) {
        document.activeElement?.blur();
        foot.end();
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
      const [a, b] = [x.home, x.el].map((el) => el.getBoundingClientRect());
      return [b.left - a.left, b.top - a.top];
    };
    let drag = null;
    let thread = null;
    function targetUnder(px, py) {
      const spots = [...things.values()].filter(isTarget).map((x) => ({ x, r: x.el.getBoundingClientRect() }));
      const far = ({ r }) => Math.hypot(centre(r)[0] - px, centre(r)[1] - py);
      const under = spots.filter(({ r }) => px > r.left - 20 && px < r.right + 20 && py > r.top - 20 && py < r.bottom + 20).sort((a, b) => far(a) - far(b))[0];
      if (under || wires) return under?.x;
      // Held by its edge, the card can lie on the place while the pointer is still beside it.
      const c = hand.el.getBoundingClientRect();
      const shared = ({ r }) => Math.max(0, Math.min(c.right, r.right) - Math.max(c.left, r.left)) * Math.max(0, Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top));
      const best = spots.sort((a, b) => shared(b) - shared(a))[0];
      return best && shared(best) > 0.35 * Math.min(c.width * c.height, best.r.width * best.r.height) ? best.x : undefined;
    }
    const mark = (over) => { for (const x of things.values()) x.el.classList.toggle("over", x === over); };
    function letGo() {
      const { thing } = drag;
      drag = null;
      thread?.remove();
      thread = null;
      thing?.el.classList.remove("dragged");
      mark(null);
    }

    window.addEventListener("pointerdown", (e) => {
      if (!e.isTrusted || !e.isPrimary || e.button !== 0 || drag) return;
      const thing = thingAt(e.target);
      const loose = Boolean(thing) && isLoose(thing);
      drag = { thing, id: e.pointerId, x: e.clientX, y: e.clientY, off: loose ? offHome(thing) : [0, 0], moved: false };
      if (loose) thing.el.setPointerCapture(e.pointerId);
    });
    window.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { thing } = drag;
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      drag.moved ||= Math.hypot(dx, dy) > 10;
      if (!drag.moved || !thing || !isLoose(thing)) return;
      if (e.pointerType === "mouse" && !(e.buttons & 1)) { // the button came up where we couldn't see it
        thing.el.style.translate = "";
        letGo();
        return take(null);
      }
      if (hand !== thing) take(thing);
      if (wires) draw((thread ??= path("line-primary")), thing, [e.clientX, e.clientY]);
      else {
        for (const a of thing.el.getAnimations()) a.cancel();
        thing.el.classList.add("dragged");
        thing.el.style.translate = `${drag.off[0] + dx}px ${drag.off[1] + dy}px`;
      }
      mark(targetUnder(e.clientX, e.clientY));
    });
    window.addEventListener("pointerup", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { thing, moved } = drag;
      const target = moved && hand && hand === thing ? targetUnder(e.clientX, e.clientY) : null;
      letGo();
      if (!moved) {
        // Beside the cards, the hand lets go.
        if (thing && (isLoose(thing) || isTarget(thing))) press(thing, false);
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
      for (const p of places) p.cards.forEach((c, i) => {
        if (wires) return draw(p.line, p, c);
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

  function playQuiz(questions, foot, tell) {
    const total = questions.length;
    const sets = questions.map((q) => make("div", "options", ...shuffled(q.options).map((o) => o.el)));
    const next = make("button", "next");
    next.type = "button";
    next.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
    foot.el.firstChild.append(next);
    let now = 0;
    let got = 0;

    function refresh() {
      questions.forEach((q, i) => {
        q.heading.classList.toggle("on", i === now);
        sets[i].classList.toggle("on", i === now);
        for (const o of q.options) usable(o.el, i === now && got === now);
      });
      const more = got > now && got < total;
      next.classList.toggle("on", more);
      next.setAttribute("aria-label", `${now + 2} / ${total}`);
    }
    function choose(o, byKey) {
      const q = questions[now];
      if (!o || got > now) return;
      for (const x of q.options) x.el.classList.toggle("missed", x === o && !o.right);
      foot.say(o.why);
      if (o.tried) return; // reading it again isn't a new try
      o.tried = true;
      q.tries++;
      o.why.classList.toggle("good", o.right);
      o.el.classList.add(o.right ? "in" : "tried");
      if (o.right) foot.fill(++got);
      refresh();
      if (byKey && got > now) (got < total ? next : document.activeElement)[got < total ? "focus" : "blur"]();
      tell({ item: o.says.slice(0, 200), right: o.right, tries: q.tries, got, total, done: got === total });
    }
    const optionAt = (target) => questions[now].options.find((o) => target instanceof Element && o.el.contains(target));

    next.addEventListener("click", (e) => {
      if (got <= now || got === total) return;
      now++;
      foot.say(null);
      refresh();
      if (e.detail === 0) sets[now].firstChild.focus();
    });
    window.addEventListener("click", (e) => {
      if (e.isTrusted) choose(optionAt(e.target), e.detail === 0);
    });
    document.addEventListener("keydown", (e) => {
      if (!e.isTrusted || e.ctrlKey || e.metaKey || e.altKey || (e.key !== "Enter" && e.key !== " ")) return;
      const o = optionAt(e.target);
      if (!o) return;
      e.preventDefault();
      if (!e.repeat) choose(o, true);
    }, true);

    refresh();
    return [make("div", "asked", ...questions.map((q) => q.heading)), make("div", "choices", ...sets)];
  }

  /* ---------- the way in ---------- */

  let settle = null;

  function set(section, tell) {
    const body = section?.querySelector(":scope > .body");
    if (!body) return;
    const takeaway = body.querySelector(".takeaway");
    takeaway?.remove();
    const cloth = make("div", "cloth");
    const build = Object.keys(GAMES).find((name) => section.matches(`.${name}`));
    if (build) {
      const reasons = all("p", body);
      const game = GAMES[build](body);
      const total = game.places.reduce((n, p) => n + p.takes.length, 0);
      const foot = footer(total, [...new Set([...game.cards, ...game.places].map((x) => x.why))].filter((p) => reasons.includes(p)), takeaway);
      cloth.append(...game.table);
      if (game.rows) cloth.style.setProperty("--rows", game.rows);
      if (game.groups) cloth.style.setProperty("--n", game.groups);
      body.replaceChildren(make("div", "board", cloth), foot.el);
      const places = play(game, foot, tell);
      settle = () => {
        if (game.rows) fitWords(cloth);
        places();
      };
    } else if (section.matches(".pop_quiz")) {
      const questions = readQuiz(body);
      const foot = footer(questions.length, questions.flatMap((q) => q.options.map((o) => o.why)), null);
      cloth.style.setProperty("--rows", Math.max(...questions.map((q) => q.options.length)));
      cloth.append(...playQuiz(questions, foot, tell));
      body.replaceChildren(make("div", "board", cloth), foot.el);
    }
  }

  window.slideGame = { set, settle: () => settle?.() };
})();
