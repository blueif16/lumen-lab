// A small script that goes in front of everything in an uploaded HTML slide. It runs in the student's frame, inside the
// sandbox, next to the teacher's own scripts. It does three things:
//   1. makes the sandbox bearable: history and storage calls that would throw there do nothing instead;
//   2. for a slide cut from a deck, shows that slide and hides the deck's own buttons, counters and bars;
//   3. keeps the deck's navigation away from the student's keys and clicks, so the slide stays put and the app's own
//      arrow keys keep working. Controls inside the slide still get everything.
// It is kept as text because it is stored inside each slide; compilers must not touch it.

export interface ShimConfig {
  /** Which data-le-slide to show. Left out for a file that is one slide. */
  slide?: number;
  /** How to get the deck there when all its slides are still in the page. */
  drive?: Drive;
  /** Presses after arriving, for slides that reveal their points one by one. */
  steps?: number;
  /** keys: the deck has only this slide left, so clicks can't move it. all: clicks, wheel and swipes are kept away too. */
  lock?: "keys" | "all";
  /** Where each slide is, in order, for a deck whose script makes them: there is nothing in the file to mark. */
  marks?: string[];
}
export type Drive = { how: "key"; key: string } | { how: "click" } | { how: "scroll" };

const SHIM = String.raw`(function (cfg) {
  "use strict";
  ["pushState", "replaceState"].forEach(function (name) {
    var real = History.prototype[name];
    History.prototype[name] = function () { try { return real.apply(this, arguments); } catch (e) {} };
  });
  ["localStorage", "sessionStorage"].forEach(function (name) {
    try { window[name].length; } catch (e) {
      var kept = new Map();
      Object.defineProperty(window, name, { configurable: true, value: {
        getItem: function (k) { return kept.has(String(k)) ? kept.get(String(k)) : null; },
        setItem: function (k, v) { kept.set(String(k), String(v)); },
        removeItem: function (k) { kept.delete(String(k)); },
        clear: function () { kept.clear(); },
        key: function (i) { return Array.from(kept.keys())[i] || null; },
        get length() { return kept.size; }
      } });
    }
  });
  if (!cfg.slide) return;

  var ATTR = "data-le-slide";
  var KEYS = /^key(down|up|press)$/;
  var PRESSES = /^(click|dblclick|auxclick|contextmenu|wheel|mousewheel|(pointer|mouse)(down|up|move)|touch(start|move|end)|hashchange|popstate)$/;
  var FIELD = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role=slider], [role=spinbutton], [role=textbox], [role=combobox]';
  var CONTROL = FIELD + ', a, button, label, summary, video, audio, canvas, [onclick], [draggable=true], [role=button], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=option]';
  var own = function () { return document.querySelector("[" + ATTR + '="' + cfg.slide + '"]'); };
  var driving = false, arrived = false;

  /* ---------- keep the deck's navigation away from real input ---------- */
  function blocked(node, e) {
    if (driving && !e.isTrusted) return false;
    var slide = own();
    // Listeners on something inside the slide are the slide's own business.
    if (node instanceof Element && slide && (node === slide ? false : !node.contains(slide))) return false;
    var t = e.target instanceof Element ? e.target : null;
    if (KEYS.test(e.type)) return !(t && (t.closest(FIELD) || (e.key === "Escape" && t.closest(CONTROL))));
    if (cfg.lock !== "all") return false;
    if (!t || !slide || !slide.contains(t)) return true;
    var control = t.closest(CONTROL);
    if (control && slide.contains(control) && control !== slide) return false;
    return !(getComputedStyle(t).cursor === "pointer" && getComputedStyle(slide).cursor !== "pointer");
  }
  var wrappers = new WeakMap();
  function wrap(fn) {
    if (!wrappers.has(fn)) wrappers.set(fn, function (e) {
      if (blocked(this, e)) return undefined;
      var out = typeof fn === "function" ? fn.call(this, e) : fn.handleEvent(e);
      if (cfg.lock === "all" && !driving && arrived) stay();
      return out;
    });
    return wrappers.get(fn);
  }
  ["addEventListener", "removeEventListener"].forEach(function (name) {
    var real = EventTarget.prototype[name];
    EventTarget.prototype[name] = function (type, fn, options) {
      var watch = fn && (KEYS.test(type) || PRESSES.test(type));
      return real.call(this || window, type, watch ? wrap(fn) : fn, options);
    };
  });
  function wrapHandlers() {
    var slide = own(), nodes = [window, document];
    for (var a = slide; a; a = a.parentElement) nodes.push(a);
    nodes.forEach(function (node) {
      ["keydown", "keyup", "keypress", "click", "wheel", "mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "hashchange"].forEach(function (type) {
        var fn = node["on" + type];
        if (typeof fn !== "function" || fn.__le) return;
        var safe = wrap(fn);
        safe.__le = true;
        node["on" + type] = safe;
      });
    });
  }

  /* ---------- hide what belongs to the deck and not to the slide ---------- */
  var NAMES = /(^|[\s_-])(nav|navigation|navbar|controls?|progress|progressbar|pager|pagination|page-?num(ber)?|slide-?num(ber)?|counter|indicators?|dots?|arrows?|hints?|toolbar|menu|overview|thumbs?|thumbnails?|toc|timer|speaker-?notes)(?=$|[\s_-])/i;
  var COUNT = /^((slide|page)\s*)?\d+\s*(\/|of|:|-|–|\||∕)\s*\d+$/i;
  function isChrome(el) {
    if (el.matches("nav, progress, dialog, [role=navigation], [role=toolbar], [role=progressbar], " + CONTROL)) return true;
    if (el.querySelector("button, input, select, progress, a[href^='#'], [onclick], [role=button], [role=progressbar]")) return true;
    if (NAMES.test((el.getAttribute("class") || "") + " " + el.id) || COUNT.test((el.textContent || "").trim())) return true;
    var r = el.getBoundingClientRect();
    return r.height > 0 && r.height <= 12 && (r.top <= 2 || r.bottom >= innerHeight - 2);
  }
  function hideChrome() {
    for (var a = own(); a && a.parentElement && a !== document.body; a = a.parentElement)
      Array.from(a.parentElement.children).forEach(function (el) {
        if (el === a || el.matches("script, style, link, template, [" + ATTR + "], [data-le-chrome]") || el.querySelector("[" + ATTR + "]")) return;
        if (!isChrome(el)) return;
        el.setAttribute("data-le-chrome", "");
        el.style.setProperty("display", "none", "important");
      });
  }

  /* ---------- bring the deck to its slide ---------- */
  function current() {
    var spots = [[.5, .5], [.5, .2], [.2, .5], [.8, .5], [.5, .8]];
    for (var i = 0; i < spots.length; i++) {
      var hit = document.elementFromPoint(innerWidth * spots[i][0], innerHeight * spots[i][1]);
      var slide = hit && hit.closest("[" + ATTR + "]");
      if (slide) return Number(slide.getAttribute(ATTR));
    }
    return 0;
  }
  var CODES = { ArrowRight: 39, ArrowDown: 40, PageDown: 34, ArrowLeft: 37, ArrowUp: 38, PageUp: 33, " ": 32, Enter: 13 };
  function advance(drive) {
    driving = true;
    try {
      if (drive.how === "scroll") { var s = own(); if (s) s.scrollIntoView({ behavior: "instant", block: "start", inline: "start" }); return; }
      var at = document.body;
      if (drive.how === "click") { at.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: innerWidth - 40, clientY: innerHeight / 2 })); return; }
      ["keydown", "keyup"].forEach(function (type) {
        at.dispatchEvent(new KeyboardEvent(type, { key: drive.key, code: drive.key === " " ? "Space" : drive.key, keyCode: CODES[drive.key], which: CODES[drive.key], bubbles: true, cancelable: true }));
      });
    } finally { driving = false; }
  }
  /* A link on the slide can lead to another slide of the deck, such as one back to its map. The app has its own way to go
     there, and this slide stays where it is. */
  var BACK = { ArrowRight: "ArrowLeft", ArrowDown: "ArrowUp", PageDown: "PageUp", " ": "ArrowLeft" };
  function stay() {
    var now = current(), same = 0;
    if (!now || now === cfg.slide) return;
    for (var i = 0; i < 300 && same < 3 && now !== cfg.slide; i++) {
      advance(now < cfg.slide || !cfg.drive.key ? cfg.drive : { how: "key", key: BACK[cfg.drive.key] || "ArrowLeft" });
      var next = current();
      same = next === now ? same + 1 : 0;
      now = next;
    }
    if (now !== cfg.slide) location.reload();
  }
  function mark() {
    (cfg.marks || []).forEach(function (at, i) { var el = document.querySelector(at); if (el) el.setAttribute(ATTR, String(i + 1)); });
  }
  function arrive() {
    mark();
    wrapHandlers();
    hideChrome();
    var drive = cfg.drive, presses = 0, steps = cfg.steps || 0;
    if (!drive) return;
    var tick = function () {
      if (cfg.lock === "all" && current() !== cfg.slide && presses++ < 300) advance(drive);
      else if (steps-- > 0) advance(drive);
      else { hideChrome(); arrived = true; document.documentElement.style.opacity = ""; return; }
      setTimeout(tick, 0);
    };
    // Passing through the other slides isn't something to watch.
    if (cfg.lock === "all") document.documentElement.style.opacity = "0";
    tick();
  }
  window.__leDeck = { current: current, advance: advance, hideChrome: hideChrome, aim: function (n) { cfg.slide = n; } };
  document.addEventListener("DOMContentLoaded", function () {
    mark();
    var now = current();
    arrive();
    // Some decks only start on load.
    window.addEventListener("load", function () { setTimeout(function () { if (!now && current() !== cfg.slide) arrive(); wrapHandlers(); hideChrome(); }, 0); });
  });
})`;

/** The script tag to put at the start of a slide's head. */
export const shimTag = (config: ShimConfig) => `<script data-le-shim>${SHIM}(${JSON.stringify(config).replace(/</g, "\\u003c")});</script>`;
