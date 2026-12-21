// Flashcards: one card at a time, turned over by a tap, then "knew it" (it's done) or "again" (it comes back two cards
// later). Only this frame keeps count, and it starts over when the frame does. The card is as big as the biggest side of
// any card, so nothing changes size from one card to the next.
// Step 2: its state is how many cards they knew and how many are still to do again, and its own mark "done" fires when they
// know them all.
(() => {
  "use strict";

  // COPY: the flashcards' words.
  const WORDS = {
    turn: "Tap the card to turn it over",
    turnLabel: "Turn the card over",
    knew: "Knew it",
    again: "Again",
    known: (n, total) => `${n} of ${total} known`,
    done: (total) => `You knew all ${total}.`,
    restart: "Start over",
  };
  /** How many cards later one marked "again" comes back. */
  const GAP = 2;

  /** Its own mark, which the spec can replace with one of the same id. The note is his, never the student's. */
  const DONE = { id: "done", when: null, note: "They know all {cards} cards now; {missed} of them needed another go." };

  function build(host, spec) {
    const { make, tex } = host;
    const cards = spec.data.cards;
    host.marks([DONE]);
    const side = (text, className) => {
      const el = make("span", className);
      tex(el, text);
      return el;
    };
    const front = make("span", "face front");
    const back = make("span", "face back");
    const card = make("button", "card", make("span", "turn", front, back));
    card.type = "button";
    card.setAttribute("aria-label", WORDS.turnLabel);
    // Every side of every card, unseen, in the same place as the card: it makes the card as big as the biggest of them.
    const sizer = make("span", "sizer", ...cards.flatMap((c) => [side(c.front, "face"), side(c.back, "face")]));
    sizer.setAttribute("aria-hidden", "true");

    const hint = make("p", "hint", WORDS.turn);
    const knew = make("button", "knew", WORDS.knew);
    const again = make("button", "again", WORDS.again);
    const restart = make("button", "restart", WORDS.restart);
    const doneLine = make("p", "done-line");
    for (const b of [knew, again, restart]) b.type = "button";
    const squares = cards.map(() => make("span", "square"));
    const count = make("span", "count");
    const deck = make("div", "deck", sizer, card);
    const main = make(
      "main", "cards",
      deck,
      make("div", "stack answer", hint, make("div", "pair", again, knew), make("div", "pair end", doneLine, restart)),
      make("footer", null, make("div", "squares", ...squares), count),
    );
    document.body.append(main);
    // The card and its buttons fit the box they're given: host.fit makes the type as big as lets them. A card is never cut
    // off, so a box that holds them tight holds them at that size whatever their size on the board.
    host.fit([main, deck]);

    let queue = [];
    let known = new Set();
    let missed = new Set(); // cards they said "again" to at least once
    let flipped = false;

    const tell = () => host.state({
      card: Math.min(known.size + 1, cards.length), cards: cards.length, known: known.size,
      again: [...missed].filter((i) => !known.has(i)).length, missed: missed.size, done: queue.length === 0,
    });

    function show() {
      const at = queue[0];
      card.classList.toggle("flipped", flipped);
      card.hidden = at === undefined;
      if (at !== undefined) {
        tex(front, cards[at].front);
        tex(back, cards[at].back);
      }
      const done = at === undefined;
      hint.classList.toggle("on", !done && !flipped);
      knew.parentElement.classList.toggle("on", !done && flipped);
      restart.parentElement.classList.toggle("on", done);
      for (const b of [knew, again]) b.tabIndex = !done && flipped ? 0 : -1;
      restart.tabIndex = done ? 0 : -1;
      doneLine.textContent = WORDS.done(cards.length);
      squares.forEach((s, i) => s.classList.toggle("done", known.has(i)));
      count.textContent = WORDS.known(known.size, cards.length);
    }

    function start() {
      queue = cards.map((_, i) => i);
      known = new Set();
      missed = new Set();
      flipped = false;
      show();
      tell();
    }

    /** The next card comes up front first, without turning over in front of them. */
    function nextCard() {
      flipped = false;
      card.classList.add("still");
      show();
      void card.offsetWidth;
      card.classList.remove("still");
      (queue.length ? card : restart).focus({ preventScroll: true });
    }

    card.addEventListener("click", () => {
      flipped = !flipped;
      show();
      if (flipped) knew.focus({ preventScroll: true });
    });
    knew.addEventListener("click", () => {
      if (!flipped) return;
      known.add(queue.shift());
      nextCard();
      tell();
      if (!queue.length) host.mark("done");
    });
    again.addEventListener("click", () => {
      if (!flipped) return;
      const at = queue.shift();
      queue.splice(Math.min(GAP, queue.length), 0, at);
      missed.add(at);
      nextCard();
      tell();
    });
    restart.addEventListener("click", () => {
      start();
      card.focus({ preventScroll: true });
    });

    start();
    host.ready();
  }

  (window.widgetKinds ??= {}).flashcards = build;
})();
