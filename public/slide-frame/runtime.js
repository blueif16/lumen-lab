// Runs first inside every slide frame, before anything the slide brought. It renders maths, fits a kit slide to its
// canvas, checks the result, and turns pointing and key presses into messages for components/frame/SlideFrame.tsx.
//
// The slide's own scripts share this page, so: the token leaves the page before they run, messages go only to the parent,
// and only real input events count (isTrusted). What a slide can still do is break itself, and the report says so.
(() => {
  "use strict";
  const me = document.currentScript;
  const { token, origin, source, interactive: startsInteractive } = JSON.parse(me.dataset.config);
  me.remove();

  const W = 1920;
  const H = 1080;
  const page = window.parent;
  const root = document.documentElement;
  const generated = source === "generated";
  let interactive = startsInteractive;

  const send = (type, fields) => page.postMessage({ ...fields, type, token }, origin);
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));

  // The policy has no switch for WebRTC, which could reach the network without it.
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection"]) delete window[name];

  /* ---------- errors ---------- */

  const errors = new Set();
  const fromExtension = (url) => /^(chrome|moz|safari-web)-extension/.test(url ?? "");

  window.addEventListener("error", (e) => {
    // Chrome raises the ResizeObserver notice on healthy pages.
    if (e.target !== window || fromExtension(e.filename) || /^ResizeObserver loop/.test(e.message)) return;
    if (e.message !== "Script error." || !errors.size) errors.add(`Script error: ${e.message}`);
  }, true);
  window.addEventListener("unhandledrejection", (e) => errors.add(`Unhandled promise rejection: ${e.reason?.message ?? e.reason}`));
  document.addEventListener("securitypolicyviolation", (e) => {
    if (fromExtension(e.blockedURI) || fromExtension(e.sourceFile)) return;
    errors.add(`Blocked: the slide tried to load ${String(e.blockedURI).slice(0, 120)} (${e.effectiveDirective}). Slides can't use the network.`);
  });

  // Every loop in a generated script asks this before each turn: see lib/slide-kit/loops.ts. The clock starts with the
  // first turn and is reset once the script gives control back, so many short loops are fine and an endless one isn't.
  let turns = 0;
  let loopStart = 0;
  window.slideLoop = () => {
    if (++turns % 512) return true;
    const now = performance.now();
    if (!loopStart) {
      loopStart = now;
      setTimeout(() => (loopStart = 0));
    } else if (now - loopStart > 400) {
      // Noted here as well, because the browser hides the message of an error that comes from a file of another origin.
      const message = "A loop ran for too long and was stopped. Check the condition that ends it.";
      errors.add(message);
      throw new Error(message);
    }
    return true;
  };

  /* ---------- small helpers ---------- */

  const all = (selector, from = document) => [...from.querySelectorAll(selector)];
  const isInline = (el) => /^(inline|contents|ruby)/.test(getComputedStyle(el).display);
  const inSvg = (el) => el instanceof SVGElement && el.tagName !== "svg";
  const SILENT = "script, style, noscript, template, title, desc, metadata, defs, option, .katex-mathml";

  function visible(el) {
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    // Text for screen readers only: a box of a pixel or so, or one that's clipped away.
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const style = getComputedStyle(a);
      if (style.clip !== "auto" && style.position === "absolute") return false;
      if (style.overflow !== "visible" && (a.clientWidth || 9) <= 2 && (a.clientHeight || 9) <= 2) return false;
    }
    return true;
  }

  /** The block a piece of text belongs to: its paragraph, cell or list item, or the <text> element in a drawing. */
  function blockOf(el) {
    if (inSvg(el)) return el.closest("text") ?? el;
    let b = el;
    while (b.parentElement && b !== document.body && isInline(b)) b = b.parentElement;
    return b;
  }

  /** Every visible piece of text under `el`: text nodes, and formulas as single pieces. */
  function* pieces(el) {
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (/\S/.test(child.data) && visible(el)) yield { node: child, el };
      } else if (child.nodeType === Node.ELEMENT_NODE && !child.matches(SILENT)) {
        if (child.matches(".katex")) {
          if (visible(child)) yield { node: child, el: child, maths: true };
        } else yield* pieces(child);
      }
    }
  }

  function rectsOf({ node, maths }) {
    if (maths) return all(".katex-html > .katex-base", node).map((b) => b.getBoundingClientRect());
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
  }

  const union = (rects) => ({
    left: Math.min(...rects.map((r) => r.left)), top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.right)), bottom: Math.max(...rects.map((r) => r.bottom)),
  });
  const alphaOf = (color) => {
    if (!color || color === "none" || color === "transparent") return 0;
    const a = /(?:\/\s*|^rgba\((?:[^,]+,){3}\s*)([\d.]+%?)\s*\)$/.exec(color)?.[1];
    return a === undefined ? 1 : parseFloat(a) / (a.endsWith("%") ? 100 : 1);
  };

  /* ---------- maths ---------- */

  const MATHS = /\\\$|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$((?:\\[\s\S]|[^$\\])+?)\$(?!\d)/g;
  const badMaths = new Set();

  /** Prices are the trap: "$5 for one, $10 for two". A formula doesn't start or end with a space, unless both ends have one. */
  function isFormula(tex) {
    const before = /^\s/.test(tex);
    const after = /\s$/.test(tex);
    return (!before && !after) || (before && after && /[\\^_=]/.test(tex));
  }

  function renderMaths() {
    const { katex } = window;
    if (!katex) return;
    const texts = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const { currentNode: n } = walker;
      if (/\$|\\[([]/.test(n.data) && !n.parentElement.closest("script, style, textarea, pre, code, svg, title, option, .katex")) texts.push(n);
    }
    for (const node of texts) {
      const text = node.data;
      const out = document.createDocumentFragment();
      let at = 0;
      MATHS.lastIndex = 0;
      for (let m; (m = MATHS.exec(text)); ) {
        const [found, block, bracket, paren, inline] = m;
        if (inline !== undefined && !isFormula(inline)) {
          MATHS.lastIndex = m.index + 1;
          continue;
        }
        out.append(text.slice(at, m.index));
        at = m.index + found.length;
        if (found === "\\$") {
          out.append("$");
          continue;
        }
        const tex = block ?? bracket ?? paren ?? inline;
        const span = document.createElement("span");
        try {
          katex.render(tex, span, { displayMode: (block ?? bracket) !== undefined, strict: "ignore", throwOnError: true });
        } catch (e) {
          badMaths.add(`This formula can't be read: ${tex.trim().slice(0, 80)} (${String(e.message).replace(/^KaTeX parse error: /, "").slice(0, 120)})`);
          span.textContent = tex;
        }
        out.append(span);
      }
      if (!at) continue;
      out.append(text.slice(at));
      node.replaceWith(out);
    }
  }

  /** A formula can't wrap inside a fraction or a matrix, so one that is wider than its column gets smaller instead. */
  function fitMaths(body) {
    for (const formula of all(".katex", body)) {
      formula.style.fontSize = "";
      const block = blockOf(formula.parentElement);
      const html = formula.querySelector(".katex-html");
      const display = formula.parentElement.matches(".katex-display");
      const need = display ? html.scrollWidth : Math.max(0, ...all(":scope > .katex-base", html).map((b) => b.offsetWidth));
      const style = getComputedStyle(block);
      const room = block.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (room > 0 && need > room + 1) formula.style.fontSize = `${Math.max(0.6, room / need) * 1.12}em`;
    }
  }

  /* ---------- fitting a kit slide ---------- */

  function withOpen(details, look) {
    const was = all("details[open]");
    details.open = true;
    const result = look();
    details.open = false;
    for (const d of was) d.open = true;
    return result;
  }

  /** How many pixels the content sticks out of the body. A few are only the air around a formula. */
  function excess(body) {
    // The cells too: a column can run into the row below it without leaving the body.
    const cells = [...body.children].filter((el) => {
      const style = getComputedStyle(el);
      return style.overflow === "visible" && !/absolute|fixed/.test(style.position);
    });
    const now = () => Math.max(...[body, ...cells].map((el) => Math.max(el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth)));
    // An option's reason is hidden until it's opened, so it's tried open as well.
    return Math.max(now(), ...all(".options > details", body).map((d) => withOpen(d, now)));
  }
  let tooTall = 0;

  function fit() {
    const section = document.querySelector("section[data-slide]");
    if (!section) return;
    let body = section.querySelector(":scope > .body");
    if (!body) {
      body = document.createElement("div");
      body.className = "body";
      const loose = [...section.children].filter((c) => !c.matches("h1, .lead, .source, script, style"));
      loose[0]?.before(body);
      body.append(...loose);
      if (!body.isConnected) return;
    }
    // About one slide in fifteen has its source line inside the body. The grid has a place for it outside.
    for (const lead of all(":scope > .lead", body)) body.before(lead);
    for (const source of all(":scope > .source", body)) section.append(source);
    const title = section.querySelector(":scope > h1");
    // One option open at a time, with no script and nothing for the model to remember.
    all(".options", body).forEach((o, i) => all(":scope > details:not([name])", o).forEach((d) => d.setAttribute("name", `kit-options-${i}`)));
    for (const size of [1.25, 1.2, 1.15, 1.1, 1.05, 1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.66]) {
      section.style.setProperty("--fit", size);
      // One line if a slightly smaller title gets there, otherwise two.
      for (const [scale, lines] of title ? [[1, 1], [0.93, 1], [0.86, 1], [1, 2], [0.88, 2], [0.76, 2]] : []) {
        section.style.setProperty("--fit-title", scale);
        if (title.clientHeight <= parseFloat(getComputedStyle(title).lineHeight) * (lines + 0.2)) break;
      }
      fitMaths(body);
      tooTall = excess(body);
      if (tooTall <= 4) break;
    }
  }

  const brightness = (color) => {
    const [r, g, b] = color.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const rgbOf = (color) => /^rgba?\((\d+), (\d+), (\d+)/.exec(color)?.slice(1).map(Number);
  const contrast = (a, b) => {
    const [lo, hi] = [brightness(a), brightness(b)].sort((x, y) => x - y);
    return (hi + 0.05) / (lo + 0.05);
  };

  /**
   * Labels that can't be read on the shape under them get the deck's ink that can. The classes for this exist (on-primary,
   * on-accent), but whether a label ends up on a strong fill depends on coordinates, and that is easy to get wrong.
   */
  function inkLabels() {
    const probe = document.createElement("i");
    document.body.append(probe);
    const inkFor = (name) => {
      probe.style.color = `var(${name})`;
      return rgbOf(getComputedStyle(probe).color);
    };
    const inks = ["--text", "--on-primary", "--on-accent"].map((name) => ({ name, color: inkFor(name) })).filter((i) => i.color);
    const ground = inkFor("--bg");
    probe.remove();
    for (const label of all("section[data-slide] .body svg text")) {
      const ink = rgbOf(getComputedStyle(label).fill);
      const r = label.getBoundingClientRect();
      if (!ink || !r.width || !visible(label)) continue;
      const grounds = [0.2, 0.5, 0.8].map((part) => {
        const hits = document.elementsFromPoint(r.left + r.width * part, (r.top + r.bottom) / 2);
        const behind = hits.slice(hits.findIndex((h) => label.contains(h)) + 1).find((h) => inSvg(h) && hides(h));
        return behind ? rgbOf(getComputedStyle(behind).fill) : ground;
      }).filter(Boolean);
      const worst = (color) => Math.min(...grounds.map((g) => contrast(color, g)));
      if (!grounds.length || worst(ink) >= 3) continue;
      const best = inks.reduce((a, b) => (worst(b.color) > worst(a.color) ? b : a));
      if (worst(best.color) > worst(ink)) label.style.fill = `var(${best.name})`;
    }
  }

  function addArrowhead() {
    document.body.insertAdjacentHTML("beforeend",
      '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><marker id="kit-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="22" markerHeight="22" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs></svg>');
  }

  /* ---------- the render check ---------- */

  const quote = (s) => {
    const t = s.replace(/\s+/g, " ").trim();
    return `"${t.length > 48 ? `${t.slice(0, 47)}…` : t}"`;
  };
  function nameOf(el) {
    const cls = typeof el.className === "string" ? el.className : el.getAttribute("class");
    return `<${el.tagName.toLowerCase()}${cls ? ` class="${cls.trim().slice(0, 40)}"` : ""}>`;
  }

  /** Fonts leave air above and below the letters. Without it, tightly set lines would count as touching. */
  const inkOf = (r) => ({ left: r.left, right: r.right, top: r.top + r.height * 0.16, bottom: r.bottom - r.height * 0.16 });

  function fadeOf(el) {
    let o = alphaOf(getComputedStyle(el).color);
    for (let a = el; a; a = a.parentElement) o *= parseFloat(getComputedStyle(a).opacity);
    return o;
  }

  /** Does this element hide what is behind it? Strokes, tints and see-through layers don't. */
  function hides(el) {
    const style = getComputedStyle(el);
    const fade = parseFloat(style.opacity);
    if (inSvg(el)) return el.tagName !== "text" && el.tagName !== "tspan" && alphaOf(style.fill) * parseFloat(style.fillOpacity) * fade >= 0.5;
    if (el.tagName === "IMG" || el.tagName === "VIDEO") return fade >= 0.5;
    return el.tagName !== "svg" && el.tagName !== "CANVAS" && (alphaOf(style.backgroundColor) * fade >= 0.5 || style.backgroundImage !== "none");
  }

  function isCovered(el, r) {
    const y = (r.top + r.bottom) / 2;
    let covered = 0;
    for (const part of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const x = r.left + (r.right - r.left) * part;
      for (const hit of document.elementsFromPoint(x, y)) {
        if (hit.contains(el) || el.contains(hit)) break;
        if (hides(hit)) {
          covered++;
          break;
        }
      }
    }
    return covered >= 2;
  }

  /** Slanted labels get a bounding box much bigger than their letters, so their boxes say nothing about touching. */
  function isSlanted(el) {
    const m = inSvg(el) ? el.getScreenCTM?.() : null;
    return Boolean(m) && Math.abs(m.b) > 0.05 * Math.abs(m.a) && Math.abs(m.a) > 0.05 * Math.abs(m.b);
  }

  function checkLayout(issues) {
    const blocks = new Map();
    for (const piece of pieces(document.body)) {
      const rects = rectsOf(piece).map(inkOf);
      // Parked far off the canvas on purpose, for screen readers.
      if (!rects.length || rects.every((r) => r.right < -200 || r.bottom < -200)) continue;
      const block = blockOf(piece.el);
      const entry = blocks.get(block) ?? { block, text: "", lines: [] };
      entry.text += piece.maths ? piece.node.querySelector("annotation")?.textContent ?? "" : piece.node.data;
      entry.lines.push(...rects.map((r) => ({ ...r, el: piece.el })));
      blocks.set(block, entry);
    }
    const list = [...blocks.values()];
    if (!list.length) return errors.add("The slide shows no text.");

    for (const { block, text, lines } of list) {
      const box = union(lines);
      const name = `${nameOf(block)} ${quote(text)}`;
      const past = { right: box.right - W, bottom: box.bottom - H, left: -box.left, top: -box.top };
      for (const [side, by] of Object.entries(past)) {
        if (by > 6) issues.add(`Text runs ${Math.round(by)}px past the ${side} edge of the slide: ${name}`);
      }
      for (let a = block; a && a !== document.body && !a.matches("section[data-slide]"); a = a.parentElement) {
        const style = getComputedStyle(a);
        if (style.overflowX === "visible" && style.overflowY === "visible") continue;
        const r = a.getBoundingClientRect();
        const by = Math.max(
          style.overflowY === "visible" ? 0 : Math.max(box.bottom - r.bottom, r.top - box.top),
          style.overflowX === "visible" ? 0 : Math.max(box.right - r.right, r.left - box.left),
        );
        if (by > 6) {
          issues.add(`Text is cut off by its container ${nameOf(a)}, ${Math.round(by)}px too small for it: ${name}`);
          break;
        }
      }
      if (lines.some((line) => isCovered(line.el, line))) issues.add(`Text is hidden behind another element: ${name}`);
    }

    // Faint text is decoration: a watermark, a big numeral behind the content.
    const solid = list.filter((b) => fadeOf(b.block) >= 0.35 && !b.block.closest('[aria-hidden="true"]') && !isSlanted(b.block));
    for (let i = 0; i < solid.length; i++) {
      for (let j = i + 1; j < solid.length; j++) {
        const [a, b] = [solid[i], solid[j]];
        if (a.block.contains(b.block) || b.block.contains(a.block)) continue;
        const touching = a.lines.some((p) => b.lines.some((q) => {
          const wide = Math.min(p.right, q.right) - Math.max(p.left, q.left);
          const high = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
          return wide > 6 && high > 0.3 * Math.min(p.bottom - p.top, q.bottom - q.top);
        }));
        if (touching) issues.add(`Two texts overlap: ${nameOf(a.block)} ${quote(a.text)} and ${nameOf(b.block)} ${quote(b.text)}`);
      }
    }
  }

  /** A coordinate worked out wrongly sends a line across the title. Labels are text, so checkLayout() looks after those. */
  function checkDrawings(issues) {
    const others = [...pieces(document.body)].filter((p) => !inSvg(p.el));
    for (const svg of all("section[data-slide] .body svg:not(.katex svg, svg svg)")) {
      // What is clipped can't reach anything.
      let clipped = false;
      for (let a = svg; a && !a.matches("section[data-slide]"); a = a.parentElement) clipped ||= getComputedStyle(a).overflow !== "visible";
      if (clipped) continue;
      const frame = svg.getBoundingClientRect();
      const texts = others.filter((p) => !svg.contains(p.el)).flatMap(rectsOf).map(inkOf);
      for (const shape of all("path, line, polyline, polygon, rect, circle, ellipse", svg)) {
        if (shape.closest("defs, marker, clipPath, mask, pattern, symbol") || !visible(shape)) continue;
        const style = getComputedStyle(shape);
        if (alphaOf(style.fill) === 0 && alphaOf(style.stroke) === 0) continue;
        const toSlide = shape.getScreenCTM();
        const length = toSlide ? shape.getTotalLength() : 0;
        let out = 0;
        let harm = false;
        for (let i = 0; length && i <= 100; i++) {
          const { x, y } = shape.getPointAtLength((length * i) / 100).matrixTransform(toSlide);
          const by = Math.max(frame.left - x, x - frame.right, frame.top - y, y - frame.bottom);
          if (by <= 12) continue; // the width of a line, or a frame drawn round everything
          out = Math.max(out, by);
          harm ||= x < -6 || y < -6 || x > W + 6 || y > H + 6 || texts.some((t) => x > t.left && x < t.right && y > t.top && y < t.bottom);
        }
        if (harm) issues.add(`A shape runs ${Math.round(out)}px out of the drawing: ${nameOf(shape)}. Check the coordinates it gets, they have to stay inside the viewBox.`);
      }
    }
  }

  function check() {
    const issues = new Set(badMaths);
    // There is always a gap below the body, so a few pixels over touch nothing.
    if (tooTall > 12) issues.add(`There is too much on the slide: the body needs ${tooTall}px more than it has, with the text already at its smallest. Cut words or rows.`);
    // Labels with pointer-events: none would look as if the shape under them were on top.
    const hittable = document.createElement("style");
    hittable.textContent = "*{pointer-events:auto!important}";
    document.head.append(hittable);
    // Measure entrances where they end, not where they happen to be.
    const moving = document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime) && a.playState !== "finished");
    const times = moving.map((a) => a.currentTime);
    for (const a of moving) a.currentTime = a.effect.getComputedTiming().endTime;

    checkLayout(issues);
    checkDrawings(issues);
    for (const d of all("details:not([open])").slice(0, 10)) withOpen(d, () => checkLayout(issues));

    moving.forEach((a, i) => (a.currentTime = times[i]));
    hittable.remove();
    return [...issues];
  }

  /* ---------- life cycle ---------- */

  // Formulas as source text and a slide resizing itself both look broken, so the first thing shown is the finished slide.
  root.style.setProperty("visibility", "hidden", "important");
  const show = () => root.style.removeProperty("visibility");
  setTimeout(show, Math.max(0, 600 - performance.now()));

  const guarded = (step) => {
    try {
      return step();
    } catch (e) {
      console.warn("slide frame:", e);
      return null;
    }
  };

  const loaded = new Promise((done) => window.addEventListener("load", done));
  /**
   * The slide can be running before the page has got round to placing its frame, when the page is busy or the frame is in a
   * display: none. Until then everything measures 0: any text seems to fit, and there seems to be none.
   */
  async function placed() {
    while (!root.getClientRects().length) await wait(performance.now() < 2000 ? 10 : 250);
  }

  document.addEventListener("DOMContentLoaded", async () => {
    await placed();
    if (generated) guarded(addArrowhead);
    guarded(renderMaths);
    if (generated) guarded(fit);
    show();
    if (generated) guarded(inkLabels); // after show(): hidden things can't be found by position. Nothing is painted in between
    void document.body.offsetHeight; // starts the font downloads, also in a frame the browser isn't painting
    await Promise.race([Promise.all([loaded, document.fonts.ready]), wait(Math.max(0, 900 - performance.now()))]);
    if (generated) guarded(fit);
    await wait(100); // errors from timers and promises that start with the slide
    const layout = generated ? (guarded(check) ?? []) : [];
    const issues = [
      ...[...errors].map((message) => ({ kind: "error", message })),
      ...layout.map((message) => ({ kind: "layout", message })),
    ].slice(0, 8);
    send("report", { issues, ms: performance.now() }); // since the frame began, with the wait for its files
  });

  window.addEventListener("message", (e) => {
    if (e.source !== page) return;
    e.stopImmediatePropagation();
    if (e.data?.type === "interactive") interactive = e.data.value === true;
    if (e.data?.type === "clear") getSelection()?.removeAllRanges();
    // A drag that has left the slide: the page sees the pointer now, and passes it on.
    if (e.data?.type === "drag") move(e.data.x, e.data.y);
    if (e.data?.type === "drop") release(e.data.x, e.data.y);
    if (e.data?.type === "snapshot") snapshot(e.data.id, e.data.bbox);
  }, true);

  /* ---------- what counts as the slide's own control ---------- */

  const PRESS = /^(click|dblclick|(pointer|mouse)(down|up|move)|touch(start|move|end)|input|change)$/;
  const pressed = new WeakSet();
  const typed = new WeakSet();
  const listen = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    if (this instanceof Element) {
      if (PRESS.test(type)) pressed.add(this);
      if (/^key/.test(type)) typed.add(this);
    }
    return listen.call(this, type, ...rest);
  };

  const NATIVE = 'button, input, select, textarea, label, summary, canvas, video, audio, [contenteditable=""], [contenteditable="true"]';
  const ROLES = /^(button|slider|checkbox|radio|switch|tab|menuitem|option|spinbutton|textbox|combobox|scrollbar|treeitem)$/;
  const HANDLERS = ["onclick", "ondblclick", "onpointerdown", "onpointermove", "onmousedown", "onmousemove", "ontouchstart"];

  function isControl(target) {
    // The cursor is inherited, so asking the target covers everything around it.
    if (/pointer|grab|resize|move/.test(getComputedStyle(target).cursor) && !target.closest("a")) return true;
    for (let el = target; el && el !== document.body && el !== root; el = el.parentElement) {
      if (el.matches(NATIVE) || ROLES.test(el.getAttribute("role") ?? "") || el.draggable === true && el.hasAttribute("draggable")) return true;
      if (pressed.has(el) || HANDLERS.some((h) => el[h])) {
        // A handler on the whole slide is the slide listening for everything. It doesn't make the slide one big button.
        const r = el.getBoundingClientRect();
        if (r.width * r.height < 0.6 * W * H) return true;
      }
    }
    return false;
  }

  /* ---------- text ---------- */

  /** The text under `el` as someone would read it: one line per block, formulas as $…$, pictures by their description. */
  function readText(el, take = (node) => node.data, takes = () => true) {
    const out = [];
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return out.push(take(node).replace(/\s+/g, " "));
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.tagName === "title" && inSvg(node)) return takes(node.ownerSVGElement) && out.push(`${node.textContent.trim()}\n`);
      if (node.matches(SILENT)) return;
      if (node.matches(".katex")) return takes(node) && out.push(`$${node.querySelector("annotation")?.textContent.trim() ?? ""}$`);
      if (!visible(node) && getComputedStyle(node).display !== "contents") return;
      const label = node.tagName === "IMG" ? node.alt : node.matches("canvas, [role=img]:not(svg)") ? node.getAttribute("aria-label") : null;
      if (label) return takes(node) && out.push(`\n${label}\n`);
      const block = inSvg(node) ? node.tagName === "text" : !isInline(node);
      if (block) out.push("\n");
      node.childNodes.forEach(walk);
      if (node.matches("td, th")) out.push(" ");
      if (block) out.push("\n");
    };
    walk(el);
    return out.join("").replace(/[^\S\n]+/g, " ").replace(/ ?\n[\n ]*/g, "\n").trim().slice(0, 8000);
  }

  function textInRange(range) {
    const { startContainer: from, endContainer: to } = range;
    const common = range.commonAncestorContainer;
    const start = common.nodeType === Node.TEXT_NODE ? common.parentElement : common;
    return readText(
      start.closest(".katex") ?? start,
      (n) => (range.intersectsNode(n) ? n.data.slice(n === from ? range.startOffset : 0, n === to ? range.endOffset : undefined) : ""),
      (el) => range.intersectsNode(el),
    );
  }

  const WORDS = new Intl.Segmenter(undefined, { granularity: "word" });

  /** Nobody means half a word. An end that falls inside one moves out to its edge. */
  function toWholeWords(range) {
    const wordAt = (node, at) => {
      if (node.nodeType !== Node.TEXT_NODE || at <= 0 || at >= node.length) return null;
      const s = WORDS.segment(node.data).containing(at);
      return s?.isWordLike && s.index < at ? { start: s.index, end: s.index + s.segment.length } : null;
    };
    const first = wordAt(range.startContainer, range.startOffset);
    const last = wordAt(range.endContainer, range.endOffset);
    if (first) range.setStart(range.startContainer, first.start);
    if (last) range.setEnd(range.endContainer, last.end);
  }

  /** What a drawn box covers, word by word. */
  function textInBox(box) {
    const holds = (r) => {
      const x = (r.left + r.right) / 2;
      const y = (r.top + r.bottom) / 2;
      return r.width > 0 && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    };
    const range = document.createRange();
    const words = (node) => {
      if (!/\S/.test(node.data)) return node.data;
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom) return "";
      if (r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom) return node.data;
      return node.data.replace(/\S+/g, (word, at) => {
        range.setStart(node, at);
        range.setEnd(node, at + word.length);
        return holds(range.getBoundingClientRect()) ? word : "";
      });
    };
    return readText(document.body, words, (el) => holds(el.getBoundingClientRect()));
  }

  /* ---------- pointing ---------- */

  function emit(kind, box, text, visual = false) {
    const bbox = [box.left / W, box.top / H, box.right / W, box.bottom / H].map((n) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4);
    send("select", { selection: bbox[2] > bbox[0] && bbox[3] > bbox[1] ? { kind, bbox, text, visual } : null });
  }

  function isOverText(x, y, target) {
    const caret = document.caretPositionFromPoint?.(x, y);
    const old = caret ? null : document.caretRangeFromPoint?.(x, y);
    const node = caret?.offsetNode ?? old?.startContainer;
    if (node?.nodeType !== Node.TEXT_NODE || !target.contains(node) || getComputedStyle(node.parentElement).userSelect === "none") return false;
    const at = caret?.offset ?? old.startOffset;
    const range = document.createRange();
    range.setStart(node, Math.max(0, at - 1));
    range.setEnd(node, Math.min(node.length, at + 1));
    return [...range.getClientRects()].some((r) => x >= r.left - 3 && x <= r.right + 3 && y >= r.top && y <= r.bottom);
  }

  const near = (r, x, y, by) => x >= r.left - by && x <= r.right + by && y >= r.top - by && y <= r.bottom + by;
  const share = (r) => ((r.right - r.left) * (r.bottom - r.top)) / (W * H);

  /** The text block with its own words at this point. Undefined if the block has none, null if the point is beside them. */
  function pickText(block, x, y) {
    const own = [...pieces(block)].filter((p) => blockOf(p.el) === block).flatMap(rectsOf);
    if (!own.length) return undefined;
    const box = union(own);
    // Beside a short line is empty space, even though the paragraph's box reaches across the slide.
    return near(box, x, y, 24) ? { box, text: readText(block) } : null;
  }

  function pickFrom(el, x, y) {
    const block = blockOf(el);
    let picture = el.closest("svg, img, picture, video, canvas, [role=img]");
    while (picture?.ownerSVGElement) picture = picture.ownerSVGElement;
    if (picture) {
      // A label in a drawing is text like any other. Anywhere else in the drawing is the drawing.
      const label = el.closest("svg text, foreignObject") && pickText(block, x, y);
      if (label) return label;
      const r = picture.getBoundingClientRect();
      // A drawing that fills the slide is its background. The largest figure the kit can make covers 0.77.
      if (share(r) >= 0.9) return null;
      const caption = picture.closest("figure")?.querySelector("figcaption");
      const text = [readText(picture) || textInBox(r), caption ? readText(caption) : ""].filter(Boolean).join("\n");
      return { box: r, text, visual: true };
    }
    if (block === document.body) return null;
    const words = pickText(block, x, y);
    if (words !== undefined) return words;
    const style = getComputedStyle(block);
    const r = block.getBoundingClientRect();
    const isCard = alphaOf(style.backgroundColor) > 0 || style.backgroundImage !== "none" || parseFloat(style.borderTopWidth) + parseFloat(style.borderLeftWidth) > 0 || style.boxShadow !== "none";
    return isCard && share(r) < 0.4 ? { box: r, text: readText(block) || textInBox(r) } : null;
  }

  function click(x, y) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el === document.body || el === root) break;
      const hit = pickFrom(el, x, y);
      if (hit) return emit("region", hit.box, hit.text, hit.visual);
    }
    send("select", { selection: null });
  }

  let press = null;
  const boxTo = (px, py) => {
    const inside = (n, max) => Math.min(max, Math.max(0, Number(n) || 0));
    const [x, y] = [inside(px, W), inside(py, H)];
    return { left: Math.min(press.x, x), top: Math.min(press.y, y), right: Math.max(press.x, x), bottom: Math.max(press.y, y) };
  };

  window.addEventListener("pointerdown", (e) => {
    if (!interactive || !e.isTrusted || !e.isPrimary || e.button !== 0 || !(e.target instanceof Element)) return;
    const overText = e.pointerType !== "touch" && isOverText(e.clientX, e.clientY, e.target);
    press = { x: e.clientX, y: e.clientY, id: e.pointerId, mode: isControl(e.target) ? "control" : overText ? "text" : "box", moved: false };
  }, true);

  window.addEventListener("mousedown", (e) => {
    if (press?.mode !== "box") return;
    e.preventDefault(); // or the browser would start selecting text
    getSelection()?.removeAllRanges();
    if (document.activeElement !== document.body) document.activeElement?.blur();
  }, true);

  function move(x, y) {
    if (!press) return;
    press.moved ||= Math.hypot(x - press.x, y - press.y) > 10;
    if (!press.moved || press.mode !== "box") return;
    const b = boxTo(x, y);
    send("band", { bbox: [b.left / W, b.top / H, b.right / W, b.bottom / H] });
  }

  function release(x, y) {
    if (!press) return;
    const { mode, moved } = press;
    const box = boxTo(x, y);
    press = null;
    if (mode === "control") return;
    // Someone who draws a box means the part of the slide in it, and not only the words.
    if (mode === "box") return moved ? emit("region", box, textInBox(box), true) : click(x, y);
    // The browser finishes its own selection after this event.
    setTimeout(() => {
      const selection = getSelection();
      const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
      if (range) toWholeWords(range);
      const text = range ? textInRange(range) : "";
      const rects = range ? [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1) : [];
      if (text && rects.length) emit("text", union(rects), text);
      else if (!moved) click(x, y);
    }, 0);
  }

  window.addEventListener("pointermove", (e) => {
    if (!press || e.pointerId !== press.id || !e.isTrusted) return;
    // The button came up somewhere we couldn't see.
    if (e.pointerType === "mouse" && !(e.buttons & 1)) return release(e.clientX, e.clientY);
    move(e.clientX, e.clientY);
    // Keeps the drag when the pointer leaves the slide.
    if (press.moved && press.mode === "box" && !root.hasPointerCapture(e.pointerId)) root.setPointerCapture(e.pointerId);
  }, true);

  window.addEventListener("pointerup", (e) => {
    if (press && e.pointerId === press.id && e.isTrusted) release(e.clientX, e.clientY);
  }, true);

  window.addEventListener("pointercancel", () => {
    if (press?.mode === "box" && press.moved) send("band", { bbox: null });
    press = null;
  }, true);

  window.addEventListener("dragstart", (e) => {
    if (interactive && !isControl(e.target instanceof Element ? e.target : root)) e.preventDefault();
  }, true);

  // A link has nowhere to go from here.
  window.addEventListener("click", (e) => {
    if (e.target instanceof Element && e.target.closest("a[href], area[href]")) e.preventDefault();
  }, true);

  /* ---------- a copy of the slide as it stands ---------- */

  /** HTML says how a slide started. What has happened to it since is written into the copy, so it looks the same without its scripts. */
  function snapshot(id, [x0, y0, x1, y1]) {
    const copy = root.cloneNode(true);
    const twins = new Map([[root, copy]]);
    const copies = copy.querySelectorAll("*");
    root.querySelectorAll("*").forEach((el, i) => twins.set(el, copies[i]));

    for (const [el, twin] of twins) {
      if (el.scrollTop || el.scrollLeft) twin.setAttribute("data-le-scroll", `${el.scrollLeft},${el.scrollTop}`);
      if (el instanceof HTMLInputElement) {
        twin.setAttribute("value", el.value);
        twin.toggleAttribute("checked", el.checked);
      } else if (el instanceof HTMLTextAreaElement) twin.textContent = el.value;
      else if (el instanceof HTMLOptionElement) twin.toggleAttribute("selected", el.selected);
      // Rules a script put in are in the sheet and not in the text of the tag.
      else if (el instanceof HTMLStyleElement && el.sheet && !el.textContent.trim()) twin.textContent = [...el.sheet.cssRules].map((r) => r.cssText).join("\n");
    }
    // Where every animation is right now.
    for (const a of document.getAnimations()) {
      const twin = !a.effect?.pseudoElement && twins.get(a.effect?.target);
      if (!twin) continue;
      const now = getComputedStyle(a.effect.target);
      for (const name of new Set(a.effect.getKeyframes().flatMap(Object.keys))) {
        const property = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
        if (now.getPropertyValue(property)) twin.style.setProperty(property, now.getPropertyValue(property), "important");
      }
      twin.style.setProperty("animation", "none", "important");
      twin.style.setProperty("transition", "none", "important");
    }
    for (const canvas of all("canvas")) {
      const img = document.createElement("img");
      for (const { name, value } of canvas.attributes) if (!/^(width|height)$/.test(name)) img.setAttribute(name, value);
      try { img.src = canvas.toDataURL(); } catch { continue; } // it holds a picture from elsewhere, which can't be read back
      const { width, height } = getComputedStyle(canvas);
      Object.assign(img.style, { width, height });
      twins.get(canvas).replaceWith(img);
    }
    for (const el of all('script, meta[http-equiv], base, link[rel="preload"]', copy)) el.remove();

    // Addresses without our own in front, so they still work where the picture is made.
    const html = `<!doctype html>${copy.outerHTML}`.replaceAll(`${origin}/`, "/");
    send("snapshot", { id, html, text: textInBox({ left: x0 * W, top: y0 * H, right: x1 * W, bottom: y1 * H }) });
  }

  /* ---------- keys ---------- */

  const MOVES = /^(Arrow|Page|Home$|End$| $)/;

  /** Does the focused control use this key itself? A slider needs the arrows, a button only Space and Enter. */
  function usesKey(el, key) {
    for (let a = el; a && a !== document.body && a !== root; a = a.parentElement) if (typed.has(a) || a.onkeydown) return true;
    const control = el.closest('input, textarea, select, button, summary, [contenteditable=""], [contenteditable="true"], [role]');
    if (!control) return false;
    if (control.matches("input[type=range], input[type=radio], [role=slider], [role=radio], [role=tab], [role=scrollbar]")) return MOVES.test(key);
    if (control.matches("button, summary, input[type=checkbox], input[type=button], input[type=submit], input[type=reset], [role=button], [role=checkbox], [role=switch]")) return key === " " || key === "Enter";
    return control.matches("input, textarea, select, [contenteditable]") || ROLES.test(control.getAttribute("role"));
  }

  window.addEventListener("keydown", (e) => {
    if (!interactive || !e.isTrusted || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.shiftKey && e.key.length > 1) return;
    if (/^(Tab|Shift|Control|Alt|Meta|CapsLock|F\d+)$/.test(e.key) || (e.target instanceof Element && usesKey(e.target, e.key))) return;
    if (MOVES.test(e.key) || e.key === "/") e.preventDefault(); // scrolling, or the browser's quick find
    send("key", { key: e.key });
  });
})();
