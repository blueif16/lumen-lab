// A formula that a web page keeps as MathML → one line of plain characters, written as the other readers do (./formulas.ts):
// (f(a + h) − f(a))/(h), x^2, lim_{h→0}. Its letters alone would give a wrong formula, with nothing to show it.
import type { DefaultTreeAdapterTypes } from "parse5";

type El = DefaultTreeAdapterTypes.Element;
const elements = (e: El) => e.childNodes.filter((c): c is El => "tagName" in c);
const text = (e: El): string => e.childNodes.map((c) => ("tagName" in c ? text(c) : "value" in c ? c.value : "")).join("");

const script = (s: string) => ([...s].length <= 1 ? s : `{${s}}`);
const single = (s: string) => [...s].length <= 1 || /^[\p{L}\p{N}.,′]*$/u.test(s) || /^[(|[][^()|[\]]*[)|\]]$/.test(s) || /^[∑∏∫∮⋃⋂]$/u.test(s) || /^(lim|max|min|sup|inf|arg ?max|arg ?min)$/.test(s);
const whole = (s: string) => (single(s.trim()) ? s : `(${s})`);
const PRIME = /^[′″‴']+$/;
/** Signs that stand over a letter: a bar, a dot, an arrow. */
const OVER: Record<string, string> = { "¯": "\u0304", "‾": "\u0304", "˙": "\u0307", "¨": "\u0308", "^": "\u0302", "ˆ": "\u0302", "~": "\u0303", "˜": "\u0303", "→": "\u20d7" };

export function mathml(e: El): string {
  const at = (i: number) => { const c = elements(e)[i]; return c ? mathml(c) : ""; };
  const all = () => elements(e).map(mathml).join("");
  switch (e.tagName) {
    case "mi": { const t = text(e).trim(); return /^\p{L}{2,}/u.test(t) ? ` ${t}` : t; }
    case "mn": case "ms": return text(e).trim();
    case "mtext": return text(e).replace(/\s+/g, " ");
    case "mo": { const t = text(e).trim(); return /^[=<>≤≥≠≈≡∈→⇒⇔+−±]$/u.test(t) ? ` ${t} ` : t === "," ? ", " : t; }
    case "mfrac": return `(${at(0).trim()})/(${at(1).trim()})`;
    case "msup": return PRIME.test(at(1).trim()) ? `${at(0)}${at(1).trim()}` : `${whole(at(0))}^${script(at(1).trim())}`;
    case "msub": return `${whole(at(0))}_${script(at(1).trim())}`;
    case "msubsup": case "munderover": return `${whole(at(0))}_${script(at(1).trim())}^${script(at(2).trim())}`;
    case "munder": return `${whole(at(0))}_${script(at(1).trim())} `;
    case "mover": { const sign = OVER[at(1).trim()]; return sign ? `${at(0)}${sign}` : `${whole(at(0))}^${script(at(1).trim())}`; }
    case "msqrt": return `√(${all().trim()})`;
    case "mroot": return `^${script(at(1).trim())}√(${at(0).trim()})`;
    case "mfenced": return `(${elements(e).map(mathml).join(", ")})`;
    case "mtable": return elements(e).map((r) => elements(r).map(mathml).map((c) => c.trim()).join(" ").trim()).filter(Boolean).join("; ");
    case "mspace": return " ";
    case "annotation": case "annotation-xml": case "mphantom": return "";
    default: return elements(e).length ? all() : text(e).trim();
  }
}
