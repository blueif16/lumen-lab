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
    const box = el.closest(".flow .box"); // its name and its note belong together
    if (box) return box;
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
    for (const source of all(".source:not(svg *)", body)) section.append(source);
    const title = section.querySelector(":scope > h1");
    // One option open at a time, with no script and nothing for the model to remember.
    all(".options", body).forEach((o, i) => all(":scope > details:not([name])", o).forEach((d) => d.setAttribute("name", `kit-options-${i}`)));
    const fitText = () => {
      let used = 1;
      for (const size of [1.25, 1.2, 1.15, 1.1, 1.05, 1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.66]) {
        section.style.setProperty("--fit", (used = size));
        // One line if a slightly smaller title gets there, otherwise two.
        for (const [scale, lines] of title ? [[1, 1], [0.93, 1], [0.86, 1], [1, 2], [0.88, 2], [0.76, 2]] : []) {
          section.style.setProperty("--fit-title", scale);
          if (title.clientHeight <= parseFloat(getComputedStyle(title).lineHeight) * (lines + 0.2)) break;
        }
        fitMaths(body);
        tooTall = excess(body);
        if (tooTall <= 4) break;
      }
      return placeFlows() * Math.min(1, used);
    };
    body.classList.remove("points-below"); // this runs again once the fonts are there
    const beside = fitText();
    if (!beside || !section.matches(".concept_diagram") || !body.querySelector(":scope > .points")) return;
    body.classList.add("points-below");
    if (fitText() > beside * 1.08 && tooTall <= 4) return;
    body.classList.remove("points-below");
    fitText();
  }

  /* ---------- boxes and arrows ---------- */

  const num = (n) => Math.round(n * 10) / 10;

  /** A path through the corners, rounded, that stops just short of where an arrowhead touches. */
  function wire(points, atStart) {
    const pts = points.map((p) => [...p]);
    const pull = (end, next) => {
      const far = Math.hypot(next[0] - end[0], next[1] - end[1]) || 1;
      const by = Math.min(9, far / 2);
      end[0] += ((next[0] - end[0]) / far) * by;
      end[1] += ((next[1] - end[1]) / far) * by;
    };
    pull(pts.at(-1), pts.at(-2));
    if (atStart) pull(pts[0], pts[1]);
    let d = `M${num(pts[0][0])} ${num(pts[0][1])}`;
    for (let i = 1; i < pts.length; i++) {
      const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
      if (!c) {
        d += `L${num(b[0])} ${num(b[1])}`;
        continue;
      }
      const [before, after] = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])];
      const r = Math.min(14, before / 2, after / 2);
      const on = (p, length) => `${num(b[0] + ((p[0] - b[0]) / length) * r)} ${num(b[1] + ((p[1] - b[1]) / length) * r)}`;
      d += `L${on(a, before)}Q${num(b[0])} ${num(b[1])} ${on(c, after)}`;
    }
    return d;
  }

  const flowIssues = new Set();
  /** The line drawn for an arrow's list item. */
  const wireOf = new WeakMap();

  function placeFlow(flow) {
    const boxes = all(".box", flow);
    const groups = all(".group", flow);
    if (!boxes.length) return;
    const parts = [...boxes, ...groups];
    const called = (name) => {
      const id = (name ?? "").trim();
      const i = parts.findIndex((p) => p.id === id);
      return i >= 0 || !id ? i : parts.findIndex((p) => p.querySelector("b, h3")?.textContent.trim().toLowerCase() === id.toLowerCase());
    };
    const items = all("[data-from]", flow);
    const links = items.map((li) => ({ li, from: called(li.dataset.from), to: called(li.dataset.to) }));
    for (const l of links) if (l.from < 0 || l.to < 0) flowIssues.add(`An arrow leads from "${l.li.dataset.from}" to "${l.li.dataset.to}", but there is no box with that id.`);
    const ids = boxes.map((b) => b.id).filter(Boolean);
    for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) < i))) flowIssues.add(`More than one box has the id "${id}", so the arrows don't know which one is meant.`);
    const known = links.filter((l) => l.from >= 0 && l.to >= 0);
    for (const l of links) if (!known.includes(l)) l.li.hidden = true;

    // "camera · prompt" breaks after the dot, not before it.
    for (const part of all(".box small, .arrows > li", flow)) for (const t of part.childNodes) if (t.nodeType === 3 && /\S [·•|→–—+/] /.test(t.data)) t.data = t.data.replace(/(\S) ([·•|→–—+/]) /g, "$1\u00a0$2 ");

    const room = { w: flow.clientWidth, h: flow.clientHeight };
    for (const el of [...boxes, ...groups, ...items, ...all(".group > h3", flow)]) el.style.width = el.style.height = "";
    const size = (el) => ({ w: Math.ceil(el.offsetWidth) + 1, h: Math.ceil(el.offsetHeight) });
    const set = (k, wide) => {
      flow.style.setProperty("--k", k);
      flow.style.setProperty("--wide", `${wide}em`);
    };
    const measure = () => ({
      boxes: boxes.map((b) => ({ ...size(b), group: b.closest(".group") ? groups.indexOf(b.closest(".group")) : null })),
      groups: groups.map((g) => ({ title: g.querySelector("h3") ? size(g.querySelector("h3")) : { w: 0, h: 0 } })),
      links: known.map(({ li, from, to }) => ({ from, to, label: li.textContent.trim() ? size(li) : null })),
    });
    // The biggest text that fits wins. At the same size, words on one line and arrows to the right read more easily.
    // Every arrangement is tried once at size 1, which tells about how big it can get. Only the promising ones are tried for real.
    const sizes = [1.5, 1.4, 1.3, 1.2, 1.1, 1, 0.92, 0.84, 0.76, 0.68];
    const measured = new Map();
    const tryOut = ({ wide, across, fold }, k) => {
      const key = `${k} ${wide}`;
      if (!measured.has(key)) {
        set(k, wide);
        measured.set(key, measure());
      }
      const placed = window.slideFlow.arrange({ ...measured.get(key), across, fold, unit: k });
      return placed && { over: Math.max(placed.w / room.w, placed.h / room.h), tight: placed.tight };
    };
    const plans = [];
    for (const [wide, worth] of [[15, 1], [11, 0.96], [8, 0.9]]) {
      for (const [across, fold, liked] of [[true, false, 1], [false, false, 0.82], [true, true, 0.8]]) {
        const plan = { wide, across, fold };
        const first = tryOut(plan, 1);
        if (first) plans.push({ ...plan, worth: worth * liked * (first.tight ? 0.7 : 1), reach: 1.06 / first.over });
      }
    }
    const hope = (p) => p.worth * Math.min(sizes[0], p.reach);
    plans.sort((a, b) => hope(b) - hope(a));
    let best = null;
    for (const plan of plans) {
      for (const k of sizes) {
        const smallest = k === sizes.at(-1);
        if (k > plan.reach && !smallest) continue;
        if (best && best.score >= k * plan.worth) break;
        const { over } = tryOut(plan, k);
        const score = over <= 1 ? k * plan.worth : -over;
        if ((over <= 1 || smallest) && (!best || score > best.score)) best = { ...plan, k, score };
        if (over <= 1) break;
      }
    }
    set(best.k, best.wide);
    flow.classList.toggle("down", !best.across);
    const drawing = measure();
    const at = (loose) => window.slideFlow.arrange({ ...drawing, across: best.across, fold: best.fold, unit: best.k, loose });
    const placed = [1.9, 1.6, 1.35, 1.15].map(at).find((p) => p.w <= room.w && p.h <= room.h) ?? at(1);
    const shrink = Math.min(1, room.w / placed.w, room.h / placed.h);
    if (shrink < 0.97) flowIssues.add(`The boxes and arrows need ${Math.round((1 / shrink - 1) * 100)}% more room than there is, with the text already at its smallest. Use fewer boxes or shorter words.`);
    // In the positions, not as a transform: moving the whole drawing would make its figure look too full.
    const [x0, y0] = [(room.w / shrink - placed.w) / 2, (room.h / shrink - placed.h) / 2];
    const shifted = (r) => ({ ...r, x: r.x + x0, y: r.y + y0 });

    const put = (el, r, from = { x: 0, y: 0 }) => {
      Object.assign(el.style, { left: `${num(r.x - from.x)}px`, top: `${num(r.y - from.y)}px`, width: `${num(r.w)}px` });
      return el;
    };
    groups.forEach((g, i) => {
      const f = placed.frames[i];
      g.hidden = !f;
      if (!f) return;
      put(g, shifted(f)).style.height = `${num(f.h)}px`;
      const title = g.querySelector("h3");
      if (title) put(title, f.title, f);
    });
    boxes.forEach((b, i) => {
      const r = placed.boxes[i];
      const frame = b.closest(".group") && placed.frames[groups.indexOf(b.closest(".group"))];
      (frame ? put(b, r, frame) : put(b, shifted(r))).style.height = `${num(r.h)}px`;
    });
    let wires = flow.querySelector(":scope > .wires");
    if (!wires) {
      wires = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      wires.setAttribute("class", "wires");
      wires.setAttribute("aria-hidden", "true");
      flow.prepend(wires);
    }
    wires.setAttribute("width", num(room.w / shrink));
    wires.setAttribute("height", num(room.h / shrink));
    wires.replaceChildren();
    known.forEach(({ li }, i) => {
      const a = placed.arrows[i];
      if (a?.label) put(li, shifted(a.label));
      li.hidden = !a?.label;
      if (!a) return;
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("class", `${li.matches(".accent") ? "line-accent" : "line"} arrow${li.matches(".dash") ? " dash" : ""}`);
      path.setAttribute("d", wire(a.points.map(([x, y]) => [x + x0, y + y0]), a.both));
      if (a.both) path.setAttribute("marker-start", "url(#kit-arrow)");
      wireOf.set(li, path);
      wires.append(path);
    });
    flow.style.transformOrigin = "0 0";
    flow.style.transform = shrink < 1 ? `scale(${shrink})` : "";
    return shrink < 1 ? best.k * shrink * 0.8 : best.score;
  }

  /** How well the worst drawing came out: the size of its text, less for wrapped words. 0 if there is none. */
  function placeFlows() {
    flowIssues.clear();
    const flows = window.slideFlow ? all("section[data-slide] .flow") : [];
    const worst = flows.length ? Math.min(...flows.map((flow) => placeFlow(flow) ?? 0)) : 0;
    game?.settle(); // the slide has just been fitted, and its cards follow
    return worst;
  }

  // Quizzes and card games. game.js came before this file, so it's taken here before anything of the slide's can touch it.
  // It gets a way to tell the moves, and never the token.
  const game = window.slideGame;
  delete window.slideGame;
  const setGame = () => game?.set(document.querySelector("section[data-slide]"), (play) => send("play", play));

  /** A slide's own script may change the words in a box, and then the box needs another size. */
  function watchFlows() {
    const flows = all("section[data-slide] .flow");
    if (!flows.length || !document.querySelector("section[data-slide] script")) return;
    let due = false;
    const watch = new MutationObserver((changes) => {
      if (due || changes.every((c) => c.target instanceof Element && c.target.closest(".wires"))) return;
      due = true;
      requestAnimationFrame(() => {
        due = false;
        placeFlows();
        watch.takeRecords();
      });
    });
    for (const flow of flows) watch.observe(flow, { childList: true, characterData: true, subtree: true });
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
        if (!touching) continue;
        let remedy = "";
        for (const { block, text } of [b, a]) {
          const drawing = block.matches(".body svg text") ? drawingOf(block.ownerSVGElement) : null;
          const label = drawing && [...labelsOf(drawing)].find((l) => l.el === block);
          if (!label) continue;
          remedy = ` ${quote(text)}: ${whereTo(drawing, label)}`;
          break;
        }
        issues.add(`Two texts overlap: ${nameOf(a.block)} ${quote(a.text)} and ${nameOf(b.block)} ${quote(b.text)}.${remedy}`);
      }
    }
  }

  /**
   * A hand-drawn picture, where every position is a guess. All in the units of the drawing, so that the numbers in the
   * messages are the ones in the HTML.
   */
  function drawingOf(svg) {
    const back = svg.getScreenCTM()?.inverse();
    if (!back) return null;
    const boxOf = (corners, m) => {
      const at = corners.map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
      const [xs, ys] = [at.map((p) => p.x), at.map((p) => p.y)];
      return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    };
    const cornersOf = (l, t, r, b) => [[l, t], [r, t], [l, b], [r, b]];
    const place = (el) => {
      const b = el.getBBox();
      return boxOf(cornersOf(b.x, b.y, b.x + b.width, b.y + b.height), back.multiply(el.getScreenCTM()));
    };
    const drawn = (el) => !el.closest("defs, marker, clipPath, mask, pattern, symbol") && visible(el);
    const marks = all("rect, circle, ellipse, polygon", svg).filter((el) => drawn(el) && (alphaOf(getComputedStyle(el).fill) || alphaOf(getComputedStyle(el).stroke)))
      .map((el) => ({ el, ...place(el), round: /circle|ellipse/.test(el.tagName) }));
    const isShape = (s) => s.right - s.left > 14 && s.bottom - s.top > 14;
    // Walking along a line is slow, so it's done once for all labels.
    const strokes = all("path, line, polyline", svg).filter((el) => drawn(el) && alphaOf(getComputedStyle(el).stroke) > 0.3).map((el) => {
      const { fill, markerStart, markerEnd } = getComputedStyle(el);
      const m = back.multiply(el.getScreenCTM());
      const length = el.getTotalLength();
      const step = Math.max(2, length / 1500);
      const points = [];
      for (let i = 0; length && i <= length; i += step) { // a path can be empty until a script fills it
        const { x, y } = el.getPointAtLength(i);
        points.push({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });
      }
      return { el, points, filled: alphaOf(fill) >= 0.5, heads: [markerStart !== "none" && points[0], markerEnd !== "none" && points.at(-1)].filter(Boolean) };
    });
    const view = svg.viewBox.baseVal;
    return {
      back, place, drawn, strokes,
      labels: all("text", svg),
      page: view?.width ? { left: view.x, top: view.y, right: view.x + view.width, bottom: view.y + view.height } : { left: 0, top: 0, right: svg.clientWidth, bottom: svg.clientHeight },
      shapes: marks.filter(isShape),
      specks: marks.filter((s) => !isShape(s)),
      fromScreen: (r) => boxOf(cornersOf(r.left, r.top, r.right, r.bottom), back),
    };
  }
  const drawings = () => all("section[data-slide] .body svg:not(.katex svg, svg svg, .wires)").map(drawingOf).filter(Boolean);
  const isInside = (a, b) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
  const overlap = (a, b) => ({ wide: Math.min(a.right, b.right) - Math.max(a.left, b.left), high: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) });
  const isAfter = (a, b) => Boolean(b.compareDocumentPosition(a) & 4);
  /** How far the nearest point of `r` is from the middle of a round shape, where 1 is its edge. */
  const fromMiddle = (r, s) => Math.hypot(
    Math.max((s.left + s.right) / 2 - r.right, r.left - (s.left + s.right) / 2, 0) / ((s.right - s.left) / 2),
    Math.max((s.top + s.bottom) / 2 - r.bottom, r.top - (s.top + s.bottom) / 2, 0) / ((s.bottom - s.top) / 2));

  function* labelsOf(drawing) {
    const { labels, page, place, drawn, shapes } = drawing;
    for (const el of labels) {
      if (!el.textContent.trim() || !drawn(el) || isSlanted(el) || fadeOf(el) < 0.35) continue;
      const p = place(el);
      const ink = { left: p.left, right: p.right, top: p.top + (p.bottom - p.top) * 0.18, bottom: p.bottom - (p.bottom - p.top) * 0.2 };
      const [x, y] = [(ink.left + ink.right) / 2, (ink.top + ink.bottom) / 2];
      const around = (s) => (s.round ? Math.hypot((x - (s.left + s.right) / 2) / (s.right - s.left), (y - (s.top + s.bottom) / 2) / (s.bottom - s.top)) < 0.5 : x > s.left && x < s.right && y > s.top && y < s.bottom);
      const home = shapes.filter((s) => around(s) && s.right - s.left < (page.right - page.left) * 0.97).sort((a, b) => (a.right - a.left) * (a.bottom - a.top) - (b.right - b.left) * (b.bottom - b.top))[0];
      let room = home && { left: home.left, right: home.right };
      if (home?.round) {
        const [rx, ry, cx, cy] = [(home.right - home.left) / 2, (home.bottom - home.top) / 2, (home.left + home.right) / 2, (home.top + home.bottom) / 2];
        const off = Math.min(1, Math.max(Math.abs(ink.top - cy), Math.abs(ink.bottom - cy)) / ry);
        room = { left: cx - rx * Math.sqrt(1 - off * off), right: cx + rx * Math.sqrt(1 - off * off) };
      }
      yield { el, ink, home, room, around, out: home ? Math.max(room.left - ink.left, ink.right - room.right) : 0 };
    }
  }

  /** What is wrong with where a label lies: it sticks out of its shape, lies on the edge of another one, or has a line through it. */
  function faultsOf({ back, shapes, strokes }, { el, ink, home, around, out }) {
    const sticksOut = out > 3;
    const on = sticksOut ? null : shapes.find((s) => {
      if (s === home || around(s) || isInside(ink, s) || s.el.contains(el)) return false;
      // The shape the label stands on covers that edge.
      if (home && out <= 0 && isInside(ink, home) && hides(home.el) && isAfter(home.el, s.el)) return false;
      if (home && isInside(home, s)) return false;
      const { wide, high } = overlap(ink, s);
      return wide > 3 && high > 1 && (!s.round || (1 - fromMiddle(ink, s)) * Math.min(s.right - s.left, s.bottom - s.top) / 2 > 3);
    });
    const toScreen = back.inverse();
    const line = strokes.find((stroke) => !stroke.filled && stroke.points.filter((p) => {
      if (p.x <= ink.left + 2 || p.x >= ink.right - 2 || p.y <= ink.top + 2 || p.y >= ink.bottom - 2) return false;
      const at = new DOMPoint(p.x, p.y).matrixTransform(toScreen);
      // A shape drawn after the line hides it there.
      const stack = document.elementsFromPoint(at.x, at.y);
      return !stack.slice(0, stack.includes(stroke.el) ? stack.indexOf(stroke.el) : stack.length).some((h) => inSvg(h) && hides(h) && isAfter(h, stroke.el));
    }).length >= 3);
    // Near the top of a circle there is little room, but further down there may be enough.
    return { sticksOut, tooWide: sticksOut && ink.right - ink.left + 12 > home.right - home.left, on, line };
  }

  /** All other text on the slide, in the units of the drawing. Measured once, and again after a label has moved. */
  function textsBeside(drawing, el) {
    drawing.texts ??= [...pieces(document.body)].flatMap((p) => rectsOf(p).map((r) => ({ el: p.el, ...drawing.fromScreen(inkOf(r)) })));
    return drawing.texts.filter((t) => !el.contains(t.el));
  }

  /**
   * The nearest place where a label is clear of every edge, line and other text, as a shift from where it is, or null. A shape
   * its middle lies in, it stays in, and it goes into no other: a number in a set means that it belongs to it. Only a label whose
   * middle is on the edge can go either way. Going up or down counts double, because above an arrow means: about this arrow.
   */
  function clearPlace(drawing, { el, ink }, reach) {
    const GAP = 8;
    const { page, shapes, specks, strokes } = drawing;
    const near = { left: ink.left - reach - GAP, right: ink.right + reach + GAP, top: ink.top - reach / 2 - GAP, bottom: ink.bottom + reach / 2 + GAP };
    const points = strokes.flatMap(({ points, heads }) => [...points, ...heads.flatMap(({ x, y }) => [{ x: x - 11, y }, { x: x + 11, y }, { x, y: y - 11 }, { x, y: y + 11 }])])
      .filter((p) => p.x > near.left && p.x < near.right && p.y > near.top && p.y < near.bottom);
    const taken = [...textsBeside(drawing, el), ...specks].filter((r) => overlap(r, near).wide > 0 && overlap(r, near).high > 0);
    const holds = (s, r) => (s.round ? [r.left, r.right].every((x) => [r.top, r.bottom].every((y) => fromMiddle({ left: x, right: x, top: y, bottom: y }, s) < 1)) : isInside(r, s));
    const misses = (s, r) => overlap(r, s).wide <= 0 || overlap(r, s).high <= 0 || (s.round && fromMiddle(r, s) > 1);
    const [w, h] = [(ink.right - ink.left) / 4, (ink.bottom - ink.top) / 4];
    const middle = { left: ink.left + w, right: ink.right - w, top: ink.top + h, bottom: ink.bottom - h };
    const stays = new Map(shapes.map((s) => [s, holds(s, middle) ? "in" : misses(s, middle) ? "out" : "either"]));

    const isClear = (r) => {
      const wide = { left: r.left - GAP, right: r.right + GAP, top: r.top - GAP, bottom: r.bottom + GAP };
      if (!isInside(r, page) || taken.some((t) => overlap(wide, t).wide > 0 && overlap(wide, t).high > 0)) return false;
      if (points.some((p) => p.x > wide.left && p.x < wide.right && p.y > wide.top && p.y < wide.bottom)) return false;
      const holding = shapes.filter((s) => holds(s, wide));
      const isHidden = (s) => holding.some((cover) => hides(cover.el) && isAfter(cover.el, s.el));
      return shapes.every((s) => (holding.includes(s) ? stays.get(s) !== "out" : stays.get(s) !== "in" && misses(s, wide)) || isHidden(s));
    };
    const shifts = [];
    for (let x = -Math.floor(reach / 4) * 4; x <= reach; x += 4) for (let y = -Math.floor(reach / 8) * 4; y <= reach / 2; y += 4) {
      const far = Math.hypot(x, 2 * y);
      if (far <= reach) shifts.push({ x, y, far });
    }
    return shifts.sort((a, b) => a.far - b.far).find(({ x, y }) => isClear({ left: ink.left + x, right: ink.right + x, top: ink.top + y, bottom: ink.bottom + y })) ?? null;
  }

  /** For the message: where the label could go, as the numbers to write. */
  function whereTo(drawing, label) {
    const { el, ink } = label;
    const to = clearPlace(drawing, label, Math.max(260, ink.right - ink.left));
    if (!to) return "There is no free place for it nearby: use fewer words, or write it outside the shapes and draw a thin line from it to what it names.";
    const m = drawing.back.multiply(el.parentNode.getScreenCTM());
    const [x, y] = [el.x.baseVal, el.y.baseVal];
    const plain = x.length === 1 && y.length === 1 && !el.hasAttribute("transform") && !el.querySelector("tspan[x], tspan[y]") && Math.abs(m.a - 1) + Math.abs(m.d - 1) + Math.abs(m.b) + Math.abs(m.c) < 0.02;
    if (plain) return `The nearest free place for it is x="${Math.round(x[0].value + to.x)}" y="${Math.round(y[0].value + to.y)}".`;
    const way = [to.x && `${Math.abs(to.x)} to the ${to.x > 0 ? "right" : "left"}`, to.y && `${Math.abs(to.y)} ${to.y > 0 ? "down" : "up"}`].filter(Boolean).join(" and ");
    return `The nearest free place for it is ${way}.`;
  }

  /** A label a little too wide for its shape, or that just touches the sides, gets a little smaller. That needs no second try by the model. */
  const shrunk = new Set();
  function fitLabels() {
    for (const el of shrunk) el.style.fontSize = ""; // this runs again once the fonts are there
    shrunk.clear();
    for (const drawing of drawings()) for (const { el, ink, room, out } of labelsOf(drawing)) {
      if (!room || out <= -6) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      const middle = (ink.left + ink.right) / 2;
      const anchor = getComputedStyle(el).textAnchor;
      const free = anchor === "middle" ? 2 * Math.min(middle - room.left, room.right - middle) : anchor === "end" ? ink.right - room.left : room.right - ink.left;
      const to = (size * (free - 16)) / (ink.right - ink.left);
      if (to >= size || to < Math.max(18, size * 0.78)) continue; // in the wrong place, or far too long: not a matter of size
      el.style.fontSize = `${num(to)}px`;
      shrunk.add(el);
    }
  }

  /**
   * A label on an edge, a line or other text, or half out of the drawing, moves to the nearest free place, if that is about as
   * far as getting clear takes. Further away it might belong to something else, so that is left to the model.
   */
  const moved = new Set();
  function moveLabels() {
    for (const el of moved) el.style.translate = "";
    moved.clear();
    // Where a control moves things, the script places the labels again and again.
    if (all("section[data-slide] .body :is(input, button, select)").length) return;
    atRest(() => {
      for (const drawing of drawings()) for (const label of labelsOf(drawing)) {
        const { sticksOut, tooWide, on, line } = faultsOf(drawing, label);
        const isOnText = () => textsBeside(drawing, label.el).some((t) => overlap(label.ink, t).wide > 1 && overlap(label.ink, t).high > 1);
        if (tooWide || !(sticksOut || on || line || !isInside(label.ink, drawing.page) || isOnText())) continue;
        const to = clearPlace(drawing, label, (label.ink.right - label.ink.left) / 2 + 24);
        if (!to) continue;
        const own = drawing.back.multiply(label.el.parentNode.getScreenCTM()).inverse();
        label.el.style.translate = `${num(own.a * to.x + own.c * to.y)}px ${num(own.b * to.x + own.d * to.y)}px`;
        moved.add(label.el);
        drawing.texts = null;
      }
    });
  }

  function checkLabels(issues) {
    for (const drawing of drawings()) for (const label of labelsOf(drawing)) {
      const { el, ink, home, room, out } = label;
      const { sticksOut, tooWide, on, line } = faultsOf(drawing, label);
      if (!sticksOut && !on && !line) continue;
      const name = `${quote(el.textContent)}, which reaches from x ${Math.round(ink.left)} to ${Math.round(ink.right)} and from y ${Math.round(ink.top)} to ${Math.round(ink.bottom)},`;
      const wide = Math.round(ink.right - ink.left);
      if (tooWide) issues.add(`The label ${quote(el.textContent)} is ${wide} wide and sticks ${Math.round(out)} out of its <${home.el.tagName}>, which has ${Math.round(room.right - room.left)} there. Make the shape at least ${wide + 30} wide and move what is next to it, or use fewer words.`);
      else if (sticksOut) issues.add(`The label ${name} crosses the edge of a <${home.el.tagName}>. ${whereTo(drawing, label)}`);
      else if (on) issues.add(`The label ${name} lies on the edge of a <${on.el.tagName}>. ${whereTo(drawing, label)}`);
      else issues.add(`The label ${name} has a line through it. ${whereTo(drawing, label)}`);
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

  /** Measures entrances where they end, not where they happen to be. */
  function atRest(measure) {
    // Labels with pointer-events: none would look as if the shape under them were on top.
    const hittable = document.createElement("style");
    hittable.textContent = "*{pointer-events:auto!important}";
    document.head.append(hittable);
    const moving = document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime) && a.playState !== "finished");
    const times = moving.map((a) => a.currentTime);
    for (const a of moving) a.currentTime = a.effect.getComputedTiming().endTime;
    try {
      measure();
    } finally {
      moving.forEach((a, i) => (a.currentTime = times[i]));
      hittable.remove();
    }
  }

  function check() {
    const issues = new Set([...badMaths, ...flowIssues]);
    // There is always a gap below the body, so a few pixels over touch nothing.
    if (tooTall > 12) issues.add(`There is too much on the slide: the body needs ${tooTall}px more than it has, with the text already at its smallest. Cut words or rows.`);
    atRest(() => {
      checkLayout(issues);
      checkDrawings(issues);
      checkLabels(issues);
      for (const d of all("details:not([open])").slice(0, 10)) withOpen(d, () => checkLayout(issues));
    });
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
  /** Everything is in its place now, so it can be measured. */
  let finished;
  const ready = new Promise((done) => (finished = done));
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
    if (generated) guarded(setGame);
    guarded(renderMaths);
    if (generated) guarded(fit);
    show();
    if (generated) guarded(fitLabels);
    if (generated) guarded(moveLabels);
    if (generated) guarded(inkLabels); // after show(): hidden things can't be found by position. Nothing is painted in between
    void document.body.offsetHeight; // starts the font downloads, also in a frame the browser isn't painting
    await Promise.race([Promise.all([loaded, document.fonts.ready]), wait(Math.max(0, 900 - performance.now()))]);
    if (generated) guarded(fit);
    if (generated) guarded(fitLabels);
    if (generated) guarded(moveLabels);
    if (generated) guarded(watchFlows);
    await wait(100); // errors from timers and promises that start with the slide
    const layout = generated ? (guarded(check) ?? []) : [];
    const issues = [
      ...[...errors].map((message) => ({ kind: "error", message })),
      ...layout.map((message) => ({ kind: "layout", message })),
    ].slice(0, 8);
    send("report", { issues, ms: performance.now() }); // since the frame began, with the wait for its files
    finished();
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
    if (e.data?.type === "targets") tellTargets(e.data.id);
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
      // A line break has no text of its own, so without this "Right<br>atrium" reads as "Rightatrium".
      if (node.tagName === "BR") return takes(node) && out.push("\n");
      if (node.matches(".flow .arrows > li")) {
        // "Tank → Filter: overflow". The page draws the arrow, so its ends aren't in the text.
        // In a game, a box whose name is still to be found goes by its number.
        const name = (id) => {
          const end = node.closest(".flow").querySelector(`[id="${CSS.escape(id ?? "")}"]`);
          return end?.querySelector(".place")?.getAttribute("aria-label") ?? end?.querySelector("b, h3")?.textContent.trim();
        };
        const label = node.textContent.trim();
        const [from, to] = [name(node.dataset.from), name(node.dataset.to)];
        return takes(node) && from && to && out.push(`\n${from} → ${to}${label && `: ${label}`}\n`);
      }
      if (node.matches(".place:not(.card)")) return takes(node) && out.push(" ___ ");
      if (node.matches(".katex")) return takes(node) && out.push(`$${node.querySelector("annotation")?.textContent.trim() ?? ""}$`);
      if (!visible(node) && getComputedStyle(node).display !== "contents") return;
      const label = node.tagName === "IMG" ? node.alt : node.matches("canvas, [role=img]:not(svg)") ? node.getAttribute("aria-label") : null;
      if (label) return takes(node) && out.push(`\n${label}\n`);
      const block = inSvg(node) ? node.tagName === "text" : !isInline(node) && !node.matches(".flow .box > :is(b, small)");
      if (node.matches(".flow .box small")) out.push(": ");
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

  const bboxOf = (r) => [r.left / W, r.top / H, r.right / W, r.bottom / H].map((n) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4);
  const selectionOf = (kind, box, text, visual = false) => {
    const bbox = bboxOf(box);
    return bbox[2] > bbox[0] && bbox[3] > bbox[1] ? { kind, bbox, text, visual } : null;
  };
  const emit = (...spot) => send("select", { selection: selectionOf(...spot) });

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
    let picture = el.closest("svg, img, picture, video, canvas, [role=img], .flow");
    while (picture?.ownerSVGElement) picture = picture.ownerSVGElement;
    if (picture) {
      // A label in a drawing is text like any other. Anywhere else in the drawing is the drawing.
      const label = el.closest("svg text, foreignObject, .flow .box, .flow .arrows > li") && pickText(block, x, y);
      if (label) return el.closest(".flow .box") ? { ...label, box: block.getBoundingClientRect() } : label;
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

  /* ---------- what can be pointed at ---------- */

  const MAX_TARGETS = 80; // as in lib/types.ts
  const MEDIA = "svg, img, picture, video, canvas, [role=img]";
  const CONTROLS = 'button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=slider], [role=checkbox], [role=switch], [role=tab], [role=combobox]';
  /** When a slide has more things than fit, the ones that can be told from the others by their neighbours go first. */
  const WORTH = { title: 0, figure: 1, box: 1, option: 1, card: 1, arrow: 2, text: 2, control: 3, label: 4 };

  const oneLine = (text) => text.replace(/\s+/g, " ").trim().slice(0, 160);
  const contains = (outer, r, by = 1) => r.left >= outer.left - by && r.right <= outer.right + by && r.top >= outer.top - by && r.bottom <= outer.bottom + by;
  const isFilled = (el) => {
    const style = getComputedStyle(el);
    return alphaOf(style.backgroundColor) > 0 || style.backgroundImage !== "none" || parseFloat(style.borderTopWidth) + parseFloat(style.borderLeftWidth) > 0 || style.boxShadow !== "none";
  };

  /** A control by its label, or by what it says. */
  function nameOfControl(el) {
    const labels = [...(el.labels ?? [])].map((l) => readText(l)).join(" ");
    return labels || el.getAttribute("aria-label") || (el.matches("input, select, textarea") ? el.placeholder || el.name : readText(el)) || "";
  }

  /** Where an arrow is. Its own middle if it goes round corners, because the box around it is mostly not the arrow. */
  function boxOfArrow(li) {
    const path = wireOf.get(li);
    const label = li.hidden ? null : li.getBoundingClientRect();
    if (!path?.isConnected) return label;
    const r = path.getBoundingClientRect();
    const pad = (b, by) => ({ left: b.left - by, right: b.right + by, top: b.top - by, bottom: b.bottom + by });
    let line = pad(r, 8);
    if (Math.min(r.width, r.height) > 60) {
      const { x, y } = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
      line = pad({ left: x, right: x, top: y, bottom: y }, 36);
    }
    return label ? union([line, label]) : line;
  }

  /** The shapes in a drawing that hold a few words of their own, each with the labels in it. */
  function boxesIn(svg, labels) {
    const shapes = all("rect, circle, ellipse, polygon, path", svg).filter((el) => !el.closest("defs, marker, clipPath, mask, pattern, symbol") && !el.hasAttribute("marker-end"));
    const boxes = new Map();
    const sized = shapes.map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 24 && r.height > 24 && share(r) < 0.25)
      .sort((a, b) => a.r.width * a.r.height - b.r.width * b.r.height);
    for (const label of labels) {
      const home = sized.find(({ el, r }) => contains(r, label.r, 4) && visible(el) && (alphaOf(getComputedStyle(el).fill) > 0 || alphaOf(getComputedStyle(el).stroke) > 0));
      if (home) boxes.set(home, [...(boxes.get(home) ?? []), label]);
    }
    return [...boxes].filter(([, inside]) => inside.length <= 3);
  }

  /** A slide without a marked title usually still has one: the largest short text near the top. The rule of lib/ingest/measure.ts. */
  function titleAmong(texts) {
    const sized = texts.map((t) => ({ t, size: parseFloat(getComputedStyle(t.el).fontSize) }));
    const sizes = sized.flatMap(({ t, size }) => Array(Math.ceil(t.text.length / 20)).fill(size)).sort((a, b) => a - b);
    const usual = sizes[sizes.length >> 1];
    return sized.filter(({ t, size }) => t.r.top < H * 0.45 && t.text.length <= 160 && (t.el.closest("h1, h2, h3, h4, [role=heading]") || size >= usual * 1.25 || texts.length === 1))
      .sort((a, b) => b.size - a.size || a.t.r.top - b.t.r.top)[0]?.t ?? null;
  }

  /** Everything on the slide that the companion can point at, in reading order. The same slide always gives the same list. */
  function findTargets() {
    const found = [];
    const add = (el, kind, text, r) => {
      if (!r) return;
      const box = { left: Math.max(0, r.left), top: Math.max(0, r.top), right: Math.min(W, r.right), bottom: Math.min(H, r.bottom) };
      if (box.right - box.left < 4 || box.bottom - box.top < 4) return;
      found.push({ el, kind, text: oneLine(text), r: box });
    };
    /** Whatever is in here has been listed, so its words aren't listed once more. */
    const taken = new Set();
    const isTaken = (el) => {
      for (let a = el; a && a !== document.body; a = a.parentElement) if (taken.has(a)) return true;
      return false;
    };
    const take = (el, kind, text, r = el.getBoundingClientRect()) => {
      if (isTaken(el) || !visible(el)) return;
      add(el, kind, text, r);
      taken.add(el);
    };

    // A slide that knows better says so itself: data-target="card".
    for (const el of all("[data-target]")) if (el.dataset.target in WORTH) take(el, el.dataset.target, readText(el));
    // A quiz or a game, as game.js lays it out. A place is called by its number or its group, and never by what belongs there.
    for (const card of all("section[data-slide] .card")) take(card, card.matches(".option") ? "option" : "card", readText(card.querySelector("b:not(.ghost)") ?? card));
    for (const place of all("section[data-slide] .place:not(.card)")) take(place.closest(".flow .box") ?? place, "box", place.getAttribute("aria-label") ?? "");
    for (const heading of all(".game_sort .cloth > h3")) taken.add(heading); // the name of the place under it
    for (const next of all("section[data-slide] .next")) take(next, "control", next.getAttribute("aria-label") ?? "");
    const title = all('h1, [data-le-kind="title"]').find((el) => visible(el) && readText(el));
    if (title) take(title, "title", readText(title), union([...pieces(title)].flatMap(rectsOf)));
    for (const flow of all(".flow")) {
      for (const box of all(".box", flow)) take(box, "box", readText(box));
      for (const li of all(".arrows > li", flow)) {
        if (isTaken(li) || !(wireOf.has(li) || visible(li))) continue;
        add(li, "arrow", readText(li), boxOfArrow(li)); // its words are hidden when there are none on the line
        taken.add(li);
      }
      for (const group of all(".group", flow)) if (visible(group)) {
        const heading = group.querySelector("h3");
        add(group, "box", heading ? readText(heading) : "", group.getBoundingClientRect());
        if (heading) taken.add(heading);
      }
      for (const svg of all("svg", flow)) taken.add(svg);
    }
    // What an option says when it's opened gives the answer away, so only its first line is listed.
    for (const el of all(".options > details")) take(el, "option", readText(el.querySelector("summary") ?? el));
    for (const el of all("[role=option], [role=radio]")) take(el, "option", readText(el));
    for (const el of all(CONTROLS)) take(el, "control", nameOfControl(el), el.labels?.length ? union([el, ...el.labels].map((x) => x.getBoundingClientRect())) : undefined);
    for (const el of all("label")) if (el.control && taken.has(el.control)) taken.add(el);

    for (const el of all(MEDIA)) {
      if (isTaken(el) || el.ownerSVGElement || el.parentElement.closest("picture, svg")) continue;
      const r = el.getBoundingClientRect();
      const labels = el.matches("svg") ? all("text, foreignObject", el).filter((t) => !t.parentElement.closest("text, foreignObject") && visible(t) && readText(t))
        .map((t) => ({ el: t, text: readText(t), r: t.getBoundingClientRect() })) : [];
      const named = [el.getAttribute("aria-label"), el.getAttribute("alt"), el.matches("svg") ? el.querySelector(":scope > title")?.textContent : null,
        el.closest("[data-le-text]")?.getAttribute("data-le-text"), el.closest("figure")?.querySelector("figcaption")?.textContent].find((t) => t?.trim()) ?? "";
      // An icon, a stripe or the background isn't something to talk about.
      const isDecoration = el.closest('[aria-hidden="true"], [data-le-kind="skip"]') || share(r) >= 0.9 || (share(r) < 0.008 && !named);
      if (visible(el)) {
        if (!isDecoration) add(el, "figure", named, r);
        const boxes = boxesIn(el, labels);
        for (const [home, inside] of boxes) add(inside[0].el, "box", inside.map((l) => l.text).join(" "), home.r);
        const boxed = new Set(boxes.flatMap(([, inside]) => inside));
        for (const l of labels) if (!boxed.has(l)) add(l.el, "label", l.text, l.r);
      }
      taken.add(el);
    }

    // The rows of a large table, and the cells of a small one.
    for (const table of all("table")) if (table.querySelectorAll("td, th").length > 24) for (const row of all("tr", table)) take(row, "text", readText(row));
    const blocks = new Map();
    for (const piece of pieces(document.body)) {
      const block = blockOf(piece.el);
      if (block === document.body || isTaken(piece.el)) continue;
      blocks.set(block, [...(blocks.get(block) ?? []), piece]);
    }
    const texts = [...blocks].flatMap(([el, own]) => {
      const rects = own.flatMap(rectsOf);
      const text = readText(el, (n) => (blockOf(n.parentElement) === el ? n.data : ""), (x) => blockOf(x) === el);
      return rects.length && /[\p{L}\p{N}]/u.test(text) ? [{ el, text, r: union(rects) }] : [];
    });
    // A card on the slide is one thing. With a single text in it, the card stands for the text.
    const cards = new Map();
    for (const t of texts) {
      for (let a = t.el; a && a !== document.body && !a.matches("section, [data-slide], table, tr, ul, ol"); a = a.parentElement) {
        if (a.matches("td, th") || !isFilled(a)) continue;
        const r = a.getBoundingClientRect();
        if (share(r) < 0.35 && r.height > 24 && contains(r, t.r, 12)) cards.set(a, [...(cards.get(a) ?? []), t]);
        break;
      }
    }
    const heading = title ? null : titleAmong(texts);
    const alone = new Set([...cards.values()].filter((inside) => inside.length === 1).flat());
    for (const [el, inside] of cards) add(el, "box", inside.map((t) => t.text).join(" "), el.getBoundingClientRect());
    for (const t of texts) if (!alone.has(t)) add(t.el, t === heading ? "title" : "text", t.text, t.r);

    const read = (t) => Number(t.el.closest("[data-le-read]")?.getAttribute("data-le-read") ?? 0);
    const inOrder = (a, b) => (b.kind === "title") - (a.kind === "title") || read(a) - read(b)
      || (a.el === b.el ? 0 : a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    found.sort(inOrder);
    const kept = found.length <= MAX_TARGETS ? found
      : found.map((t, i) => ({ t, i })).sort((a, b) => WORTH[a.t.kind] - WORTH[b.t.kind] || a.i - b.i).slice(0, MAX_TARGETS).sort((a, b) => a.i - b.i).map(({ t }) => t);
    return kept.map((t, i) => ({ ...t, n: i + 1 }));
  }

  function listTargets() {
    let list = [];
    guarded(() => atRest(() => (list = findTargets())));
    return list.map(({ n, kind, text, r }) => ({ n, kind, text, bbox: bboxOf(r) }));
  }

  /**
   * Where the slide has something on it: each line of words, and drawing, which mostly has no words and so isn't on the list.
   * A coarse map, row by row, "1" where there is some. Only for keeping the companion's bubble off it.
   */
  const PRINT = { columns: 96, rows: 54 }; // as in lib/slide-kit/messages.ts
  const SHAPES = "path, rect, circle, ellipse, line, polyline, polygon";
  function findPrint() {
    const cells = new Uint8Array(PRINT.columns * PRINT.rows);
    const size = W / PRINT.columns;
    const dot = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) cells[Math.floor(y / size) * PRINT.columns + Math.floor(x / size)] = 1; };
    const fill = (r) => {
      for (let y = Math.max(0, r.top); y < Math.min(H, r.bottom); y += size / 2) for (let x = Math.max(0, r.left); x < Math.min(W, r.right); x += size / 2) dot(x, y);
      dot(r.right - 0.5, r.bottom - 0.5);
    };
    let left = 12000; // points, so that a map with a coastline doesn't hold up the slide
    const along = (el) => {
      const matrix = el.getScreenCTM();
      const length = el.getTotalLength();
      const count = Math.min(left, 600, Math.ceil((length * Math.hypot(matrix.a, matrix.b)) / (size * 0.7)));
      for (let i = 0; i <= count; i++) {
        const { x, y } = el.getPointAtLength((length * i) / count).matrixTransform(matrix);
        dot(x, y);
      }
      left -= count;
    };
    const shows = (el) => !el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    for (const el of all("body *")) {
      const r = el.getBoundingClientRect();
      if (r.right <= 0 || r.bottom <= 0 || r.left >= W || r.top >= H || (r.width < 1 && r.height < 1)) continue;
      if (el.ownerSVGElement) {
        if (el.matches("text") && shows(el) && el.textContent.trim()) fill(r);
        if (!el.matches(`${SHAPES}, image, use`) || el.closest("defs, marker, clipPath, mask, pattern, symbol") || !shows(el)) continue;
        if (el.matches("image, use")) { if (share(r) < 0.25) fill(r); continue; }
        const style = getComputedStyle(el);
        const filled = alphaOf(style.fill) > 0 && !el.matches("line, polyline");
        if (!filled && !alphaOf(style.stroke)) continue;
        // A large shape is a panel with something on it, so only its edge counts.
        if (filled && share(r) < 0.02) fill(r); else if (share(r) < 0.9 && left > 0) along(el);
      } else if (el.matches("img, canvas, video")) {
        if (share(r) < 0.9 && shows(el)) fill(r);
      } else if (share(r) < 0.25 && !el.matches("svg, script, style") && !el.textContent.trim() && !el.querySelector("svg, img, canvas, video") && isFilled(el) && shows(el)) fill(r);
    }
    for (const piece of pieces(document.body)) for (const r of rectsOf(piece)) fill(r);
    return cells.join("");
  }
  let printed = null;
  function tellPrint() {
    let print = null;
    guarded(() => atRest(() => (print = findPrint())));
    if (print !== null && print !== printed) send("print", { print });
    printed = print;
  }

  /** The smallest thing under this point. */
  function numberAt(list, x, y) {
    const size = ({ bbox: [x0, y0, x1, y1] }) => (x1 - x0) * (y1 - y0);
    return list.filter(({ bbox: [x0, y0, x1, y1] }) => near({ left: x0 * W, top: y0 * H, right: x1 * W, bottom: y1 * H }, x, y, 12))
      .sort((a, b) => size(a) - size(b))[0]?.n ?? null;
  }

  let told = null;
  async function tellTargets(id) {
    await ready;
    const targets = listTargets();
    told = JSON.stringify(targets);
    printed = null; // a page that asks again has forgotten
    tellPrint();
    send("targets", { id, targets });
    watchTargets();
  }

  /** Once the page has asked, it also hears when things move: an option is opened, a card is put in its place, a step comes in. */
  const PAUSE = 250;
  let pause = PAUSE;
  let watching = false;
  function watchTargets() {
    if (watching) return;
    watching = true;
    let due = false;
    const look = () => {
      due = false;
      if (!interactive) return;
      tellPrint();
      const targets = listTargets();
      const now = JSON.stringify(targets);
      // A slide that never stops moving without changing anything gets looked at less and less.
      pause = now === told ? Math.min(pause * 2, 4000) : PAUSE;
      if (now !== told) send("targets", { id: null, targets });
      told = now;
      changes.takeRecords();
    };
    const soon = () => {
      if (due) return;
      due = true;
      setTimeout(look, pause);
    };
    const changes = new MutationObserver(soon);
    changes.observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "open", "hidden", "d", "transform", "x", "y", "points"] });
    for (const type of ["transitionend", "animationend", "toggle", "input"]) window.addEventListener(type, () => { pause = PAUSE; soon(); }, true);
  }

  function click(x, y) {
    let selection = null;
    for (const el of document.elementsFromPoint(x, y)) {
      if (el === document.body || el === root) break;
      const hit = pickFrom(el, x, y);
      if (!hit) continue;
      selection = selectionOf("region", hit.box, hit.text, hit.visual);
      break;
    }
    send("tap", { selection, n: numberAt(listTargets(), x, y) });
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
    if (press.mode === "control") send("touch", {});
    // He stops talking the moment they touch the slide, before anyone knows what the touch will be.
    else send("down", {});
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

  // Somebody without a mouse touches a control by a key it takes for itself: Enter on a card picks it up. Before the game has it.
  window.addEventListener("keydown", (e) => {
    if (!interactive || !e.isTrusted || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || !(e.target instanceof Element)) return;
    if (!/^(Tab|Shift|Escape|CapsLock|F\d+)$/.test(e.key) && isControl(e.target) && usesKey(e.target, e.key)) send("touch", {});
  }, true);

  /** Keys that the page knows are down. */
  const passed = new Set();
  window.addEventListener("keydown", (e) => {
    if (!interactive || !e.isTrusted || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.shiftKey && e.key.length > 1) return;
    if (/^(Tab|Shift|Control|Alt|Meta|CapsLock|F\d+)$/.test(e.key) || (e.target instanceof Element && usesKey(e.target, e.key))) return;
    if (MOVES.test(e.key) || e.key === "/") e.preventDefault(); // scrolling, or the browser's quick find
    passed.add(e.code);
    send("key", { key: e.key, repeat: e.repeat });
  });
  // The key for talking can be held, so the page has to hear when it comes up, also if the slide has been left by then.
  window.addEventListener("keyup", (e) => { if (e.isTrusted && passed.delete(e.code)) send("key", { key: e.key, up: true }); });
})();
