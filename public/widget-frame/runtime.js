// Runs inside every widget frame, right after pure.js and before the kind's own script (quiz.js, cards.js or lab.js). It is
// the only part that knows the token. It catches every error, guards loops, keeps the clock for itself, sizes the type, and
// tells components/widget/WidgetFrame.tsx `ready`, `failed`, `touch` and the keys the widget doesn't use itself.
// Step 2: it is also every kind's way to the page and to him, the same for a quiz, a 2D lab and a 3D one (the host API below:
// state, marks, actions, set and parts; docs/design/widgets.md).
//
// A lab's script shares this page, so as on slides: the token leaves the page before anything else runs, messages go only to
// the parent, and only real input counts (isTrusted). What a script can still do is break its own widget, and that is reported.
(() => {
  "use strict";
  const me = document.currentScript;
  const { token, origin, interactive: startsInteractive } = JSON.parse(me.dataset.config);
  me.remove();

  const page = window.parent;
  const root = document.documentElement;
  const P = window.widgetPure;
  const send = (type, fields) => page.postMessage({ ...fields, type, token }, origin);

  // The clock is ours. A lab moves only through the kit's loop, which stops when nobody can see it.
  const later = window.setTimeout.bind(window);
  const frame = window.requestAnimationFrame.bind(window);
  const unframe = window.cancelAnimationFrame.bind(window);
  // The policy has no switch for WebRTC, which could reach the network without it.
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection"]) delete window[name];

  let interactive = startsInteractive === true;
  let isReady = false;
  let isFailed = false;
  const hooks = { fail: [], size: [], visible: [], interactive: [], assets: [] };
  const call = (list, ...args) => {
    for (const f of list) {
      try { f(...args); } catch (e) { console.warn("widget frame:", e); }
    }
  };

  /* ---------- errors ---------- */

  /** The error's own words, and the line of the lab's script it came from when that's known. */
  function describe(error, line = null) {
    const words = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? "").replace(/^Uncaught /, "");
    const at = P.lineOf(error) ?? line;
    return P.oneLine(at ? `${words} (line ${at} of the script)` : words);
  }

  function fail(message) {
    if (isFailed) return;
    isFailed = true;
    call(hooks.fail);
    send("failed", { error: P.oneLine(message) });
  }

  const fromExtension = (url) => /^(chrome|moz|safari-web)-extension/.test(url ?? "");
  window.addEventListener("error", (e) => {
    // A picture that didn't load is the target, not the window. Chrome raises the ResizeObserver notice on healthy pages.
    if (e.target !== window || fromExtension(e.filename) || /^ResizeObserver loop/.test(e.message)) return;
    // The browser hides the words of an error that comes from a file of another origin, as ours are to this frame.
    if (!e.error && /^Script error\.?$/.test(e.message ?? "")) return fail(stopped ?? "Script error (the browser gave no details).");
    fail(describe(e.error ?? e.message, /(^|\/)lab\.js$/.test(e.filename ?? "") ? e.lineno : null));
  }, true);
  window.addEventListener("unhandledrejection", (e) => fail(`Unhandled promise rejection: ${e.reason?.message ?? e.reason}`));
  document.addEventListener("securitypolicyviolation", (e) => {
    if (fromExtension(e.blockedURI) || fromExtension(e.sourceFile)) return;
    fail(`Blocked: the widget tried to load ${String(e.blockedURI).slice(0, 120)} (${e.effectiveDirective}). Widgets can't use the network.`);
  });

  // As on slides (lib/slide-kit/loops.ts adds the calls): a loop that runs for too long without giving control back throws.
  let turns = 0;
  let loopStart = 0;
  let stopped = null;
  window.slideLoop = () => {
    if (++turns % 512) return true;
    const now = performance.now();
    if (!loopStart) {
      loopStart = now;
      later(() => (loopStart = 0));
    } else if (now - loopStart > 400) {
      stopped = "A loop ran for too long and was stopped. Check the condition that ends it.";
      throw new Error(stopped);
    }
    return true;
  };

  /** From here on only the kit keeps time: a script that asks for a timer is told what to use instead. */
  function lockTimers() {
    for (const name of ["setTimeout", "setInterval", "requestAnimationFrame", "requestIdleCallback"]) {
      window[name] = () => { throw new Error(`${name} is off in a widget. Use loop((dt, t) => { … }) for anything that moves.`); };
    }
  }

  /* ---------- the size of the type ---------- */

  // The page may scale the whole board, frame and all. It tells us by how much, so the type comes out about 15 to 19 px on
  // the screen however small the board is drawn: bigger in a big widget.
  // Whatever box he or the student gives a widget, it fits, as a lab's drawing does: a kind names what must fit (host.fit),
  // and the type is made smaller until it does. In a small box it gets small, a picture of itself, and they can resize it or
  // open it alone. FLOOR only bounds the search.
  // `size` is the thing's text size on the board (s, m, l, xl) as a factor (lib/board/sizes.ts), times the type that fits:
  // a quiz at l reads 1.25 times as large as at m, in any box. Where that is more than the box holds, a part the kind lets
  // scroll does (a quiz's questions), and what must show whole (its buttons, a flashcard) caps it.
  const FLOOR = 3;
  let scale = 1;
  let size = 1;
  let sized = false;
  const wholes = [];
  const scrollers = [];
  const overflows = (els) => els.some((el) => el.isConnected && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1));
  const setPx = (px) => { root.style.fontSize = `${px}px`; };
  /**
   * The biggest type up to `most`, in the frame's own pixels, at which none of `els` overflows. It is searched on a fixed
   * ladder of STEP screen px, so the same box gives the same type every time.
   */
  const STEP = 0.25;
  function largest(els, most) {
    setPx(most);
    if (!overflows(els)) return most;
    const rung = STEP / scale;
    let lo = Math.min(Math.ceil(FLOOR / STEP), Math.floor(most / rung));
    let hi = Math.floor(most / rung);
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      setPx(mid * rung);
      if (overflows(els)) hi = mid - 1;
      else lo = mid;
    }
    return lo * rung;
  }
  /** The type for this box and size: the biggest at which all of it fits, times the size, with its buttons always whole. */
  function bestPx() {
    const own = P.clamp(Math.min((innerWidth * scale) / 40, (innerHeight * scale) / 24), 15, 19) / scale;
    if (!wholes.length || !innerWidth || !innerHeight) return own * size;
    const want = largest([...wholes, ...scrollers], own) * size;
    return size > 1 ? largest(wholes, want) : want;
  }
  const GLIDE_MS = 300;
  let growing = 0;
  /** Sizes the type. `glide`: the size was changed on purpose, and the type grows or shrinks to it over a moment. */
  function fitType(glide = false) {
    unframe(growing);
    const from = parseFloat(root.style.fontSize) || 0;
    const to = bestPx();
    if (!glide || !from || Math.abs(to - from) < 0.2) {
      setPx(to);
      call(hooks.size);
      return;
    }
    const start = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - start) / GLIDE_MS);
      setPx(from + (to - from) * (1 - (1 - k) ** 3));
      if (k < 1) growing = frame(step);
      else call(hooks.size);
    };
    setPx(from);
    growing = frame(step);
  }
  window.addEventListener("resize", () => fitType());

  /* ---------- seen or not ---------- */

  let onScreen = true;
  let shown = !document.hidden;
  const visible = () => onScreen && shown;
  const tellVisible = () => call(hooks.visible, visible());
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      onScreen = entries.at(-1).isIntersecting;
      tellVisible();
    }).observe(root);
  }
  document.addEventListener("visibilitychange", () => {
    shown = !document.hidden;
    tellVisible();
  });

  /* ---------- what the page says ---------- */

  window.addEventListener("message", (e) => {
    if (e.source !== page) return;
    e.stopImmediatePropagation();
    const { type, value } = e.data ?? {};
    if (type === "interactive" && typeof value === "boolean" && value !== interactive) {
      interactive = value;
      call(hooks.interactive, interactive);
    }
    if (type === "scale" && typeof value === "number" && value > 0.05 && value < 20 && value !== scale) {
      scale = value;
      fitType();
    }
    // A 3D lab's models, textures and sounds, fetched by the page and handed over (stage3d.js): the frame fetches nothing.
    if (type === "assets" && Array.isArray(e.data.assets)) call(hooks.assets, e.data.assets);
    // The thing's text size. The page says it as soon as the frame has loaded, and again when he or the student changes it:
    // then the type glides to it.
    if (type === "size" && typeof value === "number" && value >= 0.5 && value <= 3) {
      const changed = sized && value !== size;
      sized = true;
      if (value === size) return;
      size = value;
      fitType(changed);
    }
    // His tools, as the page passes them on: only with the token, and only once the widget is there to take them.
    if ((type === "set" || type === "call") && e.data.token === token && isReady && !isFailed) {
      if (type === "set" && e.data.values && typeof e.data.values === "object") take(e.data.values);
      if (type === "call" && typeof e.data.action === "string") press(e.data.action);
    }
  }, true);

  /* ---------- what the student does ---------- */

  window.addEventListener("pointerdown", (e) => {
    if (interactive && e.isTrusted && e.isPrimary) send("touch", {});
  }, true);

  // Keys the widget doesn't use go on to the page, so its own keys (V to talk) work while a widget has the focus.
  const TYPING = 'input:not([type="range"], [type="checkbox"], [type="radio"], [type="button"]), textarea, select, [contenteditable=""], [contenteditable="true"]';
  function usedHere(e) {
    const t = e.target instanceof Element ? e.target : null;
    if (e.key === "Tab" || t?.closest(TYPING)) return true;
    if ((e.key === " " || e.key === "Enter") && t?.closest('button, input, [role="button"], [role="switch"], [tabindex]')) return true;
    return /^(Arrow|Home$|End$|Page)/.test(e.key) && !!t?.closest('[role="slider"], input[type="range"]');
  }
  for (const type of ["keydown", "keyup"]) {
    window.addEventListener(type, (e) => {
      if (!interactive || !e.isTrusted || e.isComposing || (type === "keydown" && e.defaultPrevented) || usedHere(e)) return;
      send("key", { key: e.key, code: e.code, up: type === "keyup", repeat: e.repeat });
    });
  }

  /* ---------- text with maths ---------- */

  let katex = null;
  const make = (tag, className, ...children) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  };
  /** Puts `text` into `el`: plain words, **bold** and $maths$. */
  function tex(el, text) {
    el.replaceChildren(...P.splitText(String(text ?? "")).map((part) => {
      if (part.kind === "text") return document.createTextNode(part.text);
      if (part.kind === "bold") return make("b", null, part.text);
      const span = make("span", "maths");
      if (!katex) span.textContent = `$${part.text}$`;
      else katex.render(part.text, span, { throwOnError: false, strict: "ignore" });
      return span;
    }));
  }

  /* ---------- state, marks, actions and parts (step 2) ---------- */

  /** At most this often a state or parts message: about 10 a second. */
  const STATE_MS = 100;
  /** The same mark again within this time is folded into the first (docs/design/board.md). */
  const MARK_QUIET_MS = 10000;
  const MAX_STATES = 40;
  const MAX_ACTIONS = 20;
  const clock = { now: () => performance.now(), later: (f, ms) => later(f, ms) };
  const values = Object.create(null);
  const names = [];
  const actions = new Map();
  const setters = [];
  let marks = [];
  let watch = P.markWatch([], MARK_QUIET_MS);
  let parts = null;
  const stateOut = P.throttle(() => send("state", { values: { ...values } }), STATE_MS, clock);
  const partsOut = P.throttle(() => send("parts", { parts }), STATE_MS, clock);

  /** The marks of the spec, and the kind's own (a quiz's "done"), which the spec can replace by using the same id. */
  function addMarks(list) {
    const ids = new Set(marks.map((m) => m.id));
    marks = [...marks, ...list.filter((m) => m && typeof m.id === "string" && !ids.has(m.id))];
    watch = P.markWatch(marks, MARK_QUIET_MS);
  }

  function fireMark(id) {
    const m = marks.find((x) => x.id === id);
    if (!m) return;
    // The page gets the state the note speaks of before the note.
    stateOut.flush();
    send("mark", { mark: id, note: P.fillNote(m.note, values) });
  }

  /** Merges values into the state. Every kind calls it for each value it has; a lab's script through report(). */
  function state(changes) {
    if (!changes || typeof changes !== "object") throw new TypeError("state() takes an object of names and values, such as {angle: 45}.");
    let changed = false;
    for (const [name, raw] of Object.entries(changes)) {
      if (!P.STATE_NAME.test(name)) throw new TypeError(`"${String(name).slice(0, 60)}" can't be the name of a state: use letters, digits, _ and . (up to 40).`);
      const value = P.stateValue(raw);
      if (value === undefined) {
        // A number that isn't one yet (0 / 0) is skipped: the next real one goes.
        if (typeof raw === "number") continue;
        throw new TypeError(`The state "${name}" can be a number, true or false, or a short text, not ${raw === null ? "null" : typeof raw}.`);
      }
      if (!(name in values)) {
        if (names.length >= MAX_STATES) throw new Error(`A widget can keep at most ${MAX_STATES} states.`);
        names.push(name);
      }
      if (values[name] === value) continue;
      values[name] = value;
      changed = true;
    }
    if (!changed || !isReady || isFailed) return;
    stateOut.poke();
    for (const id of watch.see(values, clock.now())) fireMark(id);
  }

  /** A moment worth a word to him, which the widget fires itself. Only a mark the spec (or the kind) has. */
  function mark(id) {
    if (!watch.has(id)) {
      const known = marks.map((m) => m.id);
      throw new Error(`mark("${String(id).slice(0, 40)}"): there is no mark "${String(id).slice(0, 40)}". ${known.length ? `The marks are: ${known.join(", ")}.` : "Its spec has no marks."}`);
    }
    if (isReady && !isFailed && watch.fire(id, clock.now())) fireMark(id);
  }

  function action(name, fn) {
    if (!P.STATE_NAME.test(String(name))) throw new TypeError(`action(): "${String(name).slice(0, 60)}" can't be the name of an action: use letters, digits and _.`);
    if (typeof fn !== "function") throw new TypeError(`action("${name}", …) needs a function.`);
    if (!actions.has(name) && actions.size >= MAX_ACTIONS) throw new Error(`A widget can have at most ${MAX_ACTIONS} actions.`);
    actions.set(name, fn);
  }

  function take(changes) {
    const clean = Object.create(null);
    for (const [name, raw] of Object.entries(changes).slice(0, MAX_STATES)) {
      const value = P.stateValue(raw);
      if (P.STATE_NAME.test(name) && value !== undefined) clean[name] = value;
    }
    for (const f of setters) {
      try { f(clean); } catch (e) { fail(describe(e)); }
    }
  }
  function press(name) {
    const fn = actions.get(name);
    if (!fn) return;
    try { fn(); } catch (e) { fail(describe(e)); }
  }

  /** Where its named parts are, in the frame's CSS pixels. Sent when they change, at most 10 times a second. */
  function setParts(rects) {
    const next = Object.create(null);
    for (const [name, r] of Object.entries(rects ?? {}).slice(0, MAX_STATES)) {
      if (!P.STATE_NAME.test(name) || !r || ![r.x, r.y, r.w, r.h].every(Number.isFinite)) continue;
      next[name] = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
    }
    if (parts && JSON.stringify(parts) === JSON.stringify(next)) return;
    parts = next;
    if (isReady && !isFailed) partsOut.poke();
  }

  /* ---------- what they were asked, and how it went ---------- */

  const TRY_TEXT = 200;
  /** After a night it is asked anew (LATER_MS in lib/recall/schedule.ts): a widget may stay open that long. */
  const NIGHT_MS = 8 * 3600000;
  const asked = new Map();
  /**
   * They answered a question of the widget's, and it has been judged: the page keeps it for them (lib/recall), so that it comes
   * back on a later day. Every kind calls it once for each try, and only where there is a right answer. `q` is the kind's own
   * name for the question, which lib/widgets/asked.ts reads; `picked` what they said, or null when they asked to see it. The
   * tries are counted here, and once a question was right, further tries at it say nothing new.
   */
  function tried(q, { picked = null, right, sure = null, helped = false }) {
    if (!isReady || isFailed || !interactive || !P.STATE_NAME.test(q)) return;
    let so = asked.get(q);
    if (!so || Date.now() - so.at > NIGHT_MS) asked.set(q, so = { n: 0, missed: [], solved: false, at: 0 });
    if (so.solved) return;
    so.n++;
    so.at = Date.now();
    so.solved = right === true;
    const said = picked === null ? null : String(picked).replace(/\s+/g, " ").trim().slice(0, TRY_TEXT) || null;
    const before = so.missed.slice(-3);
    if (!so.solved && said && !so.missed.includes(said)) so.missed.push(said);
    send("answer", {
      answer: { q, picked: said, right: so.solved, nth: so.n, ...(so.n === 1 && typeof sure === "boolean" && { sure }), ...(so.n === 1 && helped && { helped: true }), ...(before.length && { missed: before }) },
    });
  }

  /* ---------- ready ---------- */

  /**
   * After the first drawing is in the page. Not after a frame: a browser draws no frames for a frame that is off the screen,
   * and a widget further down the board is as ready as one in view. Errors from what the widget started come first.
   */
  function ready() {
    if (isReady || isFailed) return;
    later(() => {
      if (isReady || isFailed) return;
      isReady = true;
      send("ready", { offers: { state: [...names], actions: [...actions.keys()], marks: marks.map((m) => m.id) } });
      watch.prime(values);
      if (names.length) send("state", { values: { ...values } });
      if (parts) send("parts", { parts });
    });
  }

  const host = {
    get interactive() { return interactive; },
    get visible() { return visible(); },
    get failed() { return isFailed; },
    onFail: (f) => hooks.fail.push(f),
    onSize: (f) => hooks.size.push(f),
    onVisible: (f) => hooks.visible.push(f),
    onInteractive: (f) => hooks.interactive.push(f),
    onAssets: (f) => hooks.assets.push(f),
    ready, fail, describe, tex, make, frame, unframe, lockTimers,
    /** Step 2, the same for every kind: */
    state, mark, action, parts: setParts,
    /** fn(values) when he sets values (`set`): the kind moves its controls as if the student did. */
    onSet: (f) => setters.push(f),
    /** One try at a question, judged: tried("q2", {picked: "Gas", right: false, sure: true, helped: false}). */
    tried,
    /** The kind's own marks, such as a quiz's "done". A mark of the spec with the same id is used instead. */
    marks: (list) => addMarks(Array.isArray(list) ? list : []),
    /** The state now, for the kind to read back. */
    values: () => ({ ...values }),
    /** The size of the type, in the frame's own pixels. */
    rem: () => parseFloat(root.style.fontSize) || 16,
    /**
     * What must fit the frame (see fitType): `whole`, an element or a list of them, always shows whole; `parts` fit too at
     * the kind's own size, and may scroll inside themselves when it is made bigger than the box holds.
     */
    fit: (whole, ...more) => {
      wholes.push(...[whole].flat().filter((el) => el instanceof Element));
      scrollers.push(...more.filter((el) => el instanceof Element));
      fitType();
    },
  };

  document.addEventListener("DOMContentLoaded", () => {
    // The kinds and KaTeX are taken here, before a lab's script could touch them.
    const kinds = window.widgetKinds ?? {};
    delete window.widgetKinds;
    delete window.widgetPure;
    katex = window.katex ?? null;
    const block = document.getElementById("widget");
    let spec;
    try {
      spec = JSON.parse(block.textContent);
    } catch {
      return fail("The widget's data couldn't be read.");
    }
    block.remove();
    addMarks(Array.isArray(spec?.marks) ? spec.marks : []);
    fitType();
    // A font that arrives late changes how much room the words take.
    document.fonts?.ready.then(() => fitType(), () => {});
    const build = Object.hasOwn(kinds, spec?.kind) ? kinds[spec.kind] : null;
    if (!build) return fail(`There is no widget of the kind "${spec?.kind}".`);
    try {
      build(host, spec);
    } catch (e) {
      fail(describe(e));
    }
  });
})();
