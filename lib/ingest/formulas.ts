// A formula that a file keeps as a tree (Word's own kind) → one line of plain characters: (a + b)/(c), x^2, a_i, √(x),
// ∑_{i=1}^{n}. The same way the PDF reader writes them (./lines.ts, ./signs.ts).
import { child, nodes, on, textIn, val, type Node } from "./ooxml";

const script = (s: string) => (s.length <= 1 ? s : `{${s}}`);
const grouped = (s: string) => (/^[\p{L}\p{N}.,′]*$/u.test(s) || /^\(.*\)$/.test(s) && !/\).*\(/.test(s) ? s : `(${s})`);
const of = (n: Node | undefined, name: string) => all(child(n, name));
const all = (n: Node | undefined): string => nodes(n).map(formula).join("");
const property = (n: Node, name: string, otherwise: string) => {
  const p = child(nodes(n).find((c) => c.name.endsWith("Pr")), name);
  return p ? val(p) ?? "" : otherwise;
};

export function formula(n: Node): string {
  switch (n.name) {
    case "m:r": return nodes(n).filter((c) => c.name === "m:t" || c.name === "w:t").map(textIn).join("");
    case "m:f": {
      const [a, b] = [of(n, "m:num"), of(n, "m:den")];
      return property(n, "m:type", "bar") === "noBar" ? `(${a} over ${b})` : `(${a})/(${b})`;
    }
    case "m:sSup": return `${grouped(of(n, "m:e"))}^${script(of(n, "m:sup"))}`;
    case "m:sSub": return `${grouped(of(n, "m:e"))}_${script(of(n, "m:sub"))}`;
    case "m:sSubSup": return `${grouped(of(n, "m:e"))}_${script(of(n, "m:sub"))}^${script(of(n, "m:sup"))}`;
    case "m:sPre": return `_${script(of(n, "m:sub"))}^${script(of(n, "m:sup"))}${of(n, "m:e")}`;
    case "m:rad": { const root = of(n, "m:deg"); return `${root ? `^${script(root)}` : ""}√(${of(n, "m:e")})`; }
    case "m:nary": {
      const [low, high] = [of(n, "m:sub"), of(n, "m:sup")];
      return `${property(n, "m:chr", "∫") || "∫"}${low && `_${script(low)}`}${high && `^${script(high)}`} ${of(n, "m:e")}`;
    }
    case "m:d": return `${property(n, "m:begChr", "(")}${nodes(n).filter((c) => c.name === "m:e").map(all).join(property(n, "m:sepChr", "|"))}${property(n, "m:endChr", ")")}`;
    case "m:func": return `${of(n, "m:fName")} ${of(n, "m:e")}`;
    case "m:limLow": return `${of(n, "m:e")}_${script(of(n, "m:lim"))}`;
    case "m:limUpp": return `${of(n, "m:e")}^${script(of(n, "m:lim"))}`;
    case "m:m": return nodes(n).filter((c) => c.name === "m:mr").map((r) => nodes(r).filter((c) => c.name === "m:e").map(all).join(", ")).join("; ");
    case "m:eqArr": return nodes(n).filter((c) => c.name === "m:e").map(all).join("; ");
    case "m:acc": return `${of(n, "m:e")}${property(n, "m:chr", "\u0302")}`;
    case "m:bar": return `${of(n, "m:e")}\u0305`;
    case "m:phant": return on(child(child(n, "m:phantPr"), "m:show")) ? of(n, "m:e") : "";
    default: return n.name.endsWith("Pr") ? "" : all(n);
  }
}
