// A quiz: one question at a time, its options in an order that follows from their words (so the same quiz always looks the
// same), the reason for each pick, another try after a wrong one, and a row of squares that fill in. Nothing moves or
// changes size while they play: all questions lie on top of each other and take the room of the biggest, and so do the
// options and the reasons. It fits any box: the type is made as big as lets all that fit, and Next is always in view.
// Step 2: its state is the question they're on, how many are answered and how many were right at the first try, and its
// own mark "done" fires when all are answered.
(() => {
  "use strict";
  const P = window.widgetPure;

  // COPY: the quiz's buttons.
  const WORDS = {
    next: "Next",
    again: "Start again",
    progress: (got, total) => `${got} of ${total} answered`,
  };

  /** Its own mark, which the spec can replace with one of the same id. The note is his, never the student's. */
  const DONE = { id: "done", when: null, note: "They answered all {questions} questions, {right} of them right at the first try." };

  function build(host, spec) {
    const { make, tex } = host;
    host.marks([DONE]);
    const questions = spec.data.questions.map((q, n) => ({
      n,
      el: make("p", "question"),
      options: P.shuffled(q.options, (o) => o.text).map((o) => ({ text: o.text, right: o.right, reason: o.why, el: make("button", "option"), why: make("p", "why") })),
      set: make("div", "options"),
    }));
    for (const q of questions) {
      tex(q.el, spec.data.questions[q.n].question);
      for (const o of q.options) {
        o.el.type = "button";
        o.el.append(make("span", "mark"), make("span", "words"));
        tex(o.el.lastChild, o.text);
        tex(o.why, o.reason);
        q.set.append(o.el);
      }
    }
    const whys = questions.flatMap((q) => q.options.map((o) => o.why));
    const squares = questions.map(() => make("span", "square"));
    const row = make("div", "squares", ...squares);
    const next = make("button", "next");
    next.type = "button";
    // All of it fits the box it's given: host.fit makes the type as big as lets it. The footer with Next is outside what is
    // asked, so when the quiz is made bigger than its box holds, only the questions scroll.
    const body = make(
      "div", "body",
      make("div", "stack asked", ...questions.map((q) => q.el)),
      make("div", "stack choices", ...questions.map((q) => q.set)),
      make("div", "stack reasons", ...whys),
    );
    const main = make("main", "quiz", body, make("footer", null, row, next));
    document.body.append(main);
    host.fit(main, body);

    let now = 0;
    let got = 0; // questions answered right
    let first = 0; // of those, right at the first try
    let said = null;

    const tell = () => host.state({ question: now + 1, questions: questions.length, answered: got, right: first, done: got === questions.length });

    function refresh() {
      questions.forEach((q, i) => {
        const on = i === now;
        q.el.classList.toggle("on", on);
        q.set.classList.toggle("on", on);
        for (const o of q.options) {
          const open = on && got === now && !o.tried;
          o.el.setAttribute("aria-disabled", String(!open));
          o.el.tabIndex = open ? 0 : -1;
          // Once it's answered, the options nobody tried step back.
          o.el.classList.toggle("closed", on && got > now && !o.tried);
        }
      });
      squares.forEach((s, i) => {
        s.classList.toggle("done", i < got);
        s.classList.toggle("now", i === now && got === now);
      });
      row.setAttribute("aria-label", WORDS.progress(got, questions.length));
      for (const w of whys) w.classList.toggle("on", w === said);
      const answered = got > now;
      next.classList.toggle("on", answered);
      next.textContent = answered && got === questions.length ? WORDS.again : WORDS.next;
      next.tabIndex = answered ? 0 : -1;
    }

    function choose(o) {
      const q = questions[now];
      if (got > now || o.tried) return;
      const firstTry = !q.options.some((x) => x.tried);
      o.tried = true;
      o.el.classList.add(o.right ? "got" : "missed");
      o.why.classList.toggle("good", o.right);
      said = o.why;
      if (o.right) {
        got++;
        if (firstTry) first++;
      }
      refresh();
      tell();
      if (got === questions.length) host.mark("done");
      if (o.right) next.focus({ preventScroll: true });
      else q.options.find((x) => !x.tried)?.el.focus({ preventScroll: true });
    }

    for (const q of questions) for (const o of q.options) o.el.addEventListener("click", () => choose(o));
    next.addEventListener("click", () => {
      if (got <= now) return;
      if (got === questions.length) {
        // From the start, as if it had just been put on the board.
        now = 0;
        got = 0;
        first = 0;
        for (const q of questions) for (const o of q.options) {
          o.tried = false;
          o.el.classList.remove("got", "missed");
        }
      } else now++;
      said = null;
      refresh();
      tell();
      questions[now].options[0].el.focus({ preventScroll: true });
    });

    refresh();
    tell();
    host.ready();
  }

  (window.widgetKinds ??= {}).quiz = build;
})();
