// Makes the loops in a generated slide stop by themselves.
//
// Chrome runs all sandboxed frames of a page in one process. A slide with an endless loop therefore freezes every other
// slide too, and removing its iframe doesn't help, because the loop never gives control back. So each while, do and for
// asks `slideLoop()` first (runtime.js), which throws once a loop has run for too long. The slide then fails its render
// check like any other broken script, and nothing else is affected.
//
// This reads JavaScript just well enough to find loop conditions: it skips strings, templates, comments and regular
// expressions, and matches brackets. If it loses track, the script is left as it was.

/** After these, a slash starts a regular expression and not a division. */
const BEFORE_REGEX = new Set(["return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "yield", "await", "instanceof"]);
const WORD = /[\p{L}\p{N}_$]+/uy;
const SPACE = /(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)+/y;

const match = (re: RegExp, s: string, at: number) => {
  re.lastIndex = at;
  return re.exec(s)?.[0] ?? "";
};
const afterSpace = (s: string, at: number) => at + match(SPACE, s, at).length;

type Open = { close: string; kind?: "while" | "for" | "template"; semicolons?: number; wrapped?: boolean };

export function guardLoops(js: string): string {
  if (!/\b(while|for)\b/.test(js)) return js;
  const stack: Open[] = [];
  let out = "";
  let i = 0;
  let before = ""; // the last token that isn't space: a word, or one character

  const copy = (n: number) => {
    out += js.slice(i, i + n);
    i += n;
  };
  /** From inside a template to its end, or to the next ${ */
  const template = (): boolean => {
    const part = match(/(?:[^`\\$]|\\[\s\S]|\$(?!\{))*/y, js, i);
    copy(part.length);
    if (js[i] === "`") {
      copy(1);
      before = ")"; // a value, like a closing bracket
      return true;
    }
    if (!js.startsWith("${", i)) return false;
    copy(2);
    stack.push({ close: "}", kind: "template" });
    before = "{";
    return true;
  };

  while (i < js.length) {
    const space = match(SPACE, js, i);
    if (space) {
      copy(space.length);
      continue;
    }
    const word = match(WORD, js, i);
    if (word) {
      copy(word.length);
      const isKeyword = before !== "." && (word === "while" || word === "for");
      before = word;
      if (!isKeyword) continue;
      let at = afterSpace(js, i);
      if (word === "for" && js.startsWith("await", at)) at = afterSpace(js, at + 5);
      if (js[at] !== "(") continue; // a property called `for`
      copy(at + 1 - i);
      before = "(";
      if (word === "while") out += "slideLoop()&&(";
      stack.push({ close: ")", kind: word, semicolons: 0 });
      continue;
    }
    const c = js[i];
    if (c === '"' || c === "'") {
      const string = match(c === '"' ? /"(?:[^"\\\n]|\\[\s\S])*"/y : /'(?:[^'\\\n]|\\[\s\S])*'/y, js, i);
      if (!string) return js;
      copy(string.length);
      before = ")";
      continue;
    }
    if (c === "`") {
      copy(1);
      if (!template()) return js;
      continue;
    }
    if (c === "/" && (!/[\p{L}\p{N}_$)\]}]$/u.test(before) || BEFORE_REGEX.has(before))) {
      const regex = match(/\/(?:[^/\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\//y, js, i);
      if (!regex) return js;
      copy(regex.length);
      before = ")";
      continue;
    }
    const top = stack.at(-1);
    if (c === "(" || c === "[" || c === "{") stack.push({ close: { "(": ")", "[": "]", "{": "}" }[c] });
    else if (c === ")" || c === "]" || c === "}") {
      if (top?.close !== c) return js;
      stack.pop();
      if (top.kind === "while") out += ")";
      if (top.kind === "template") {
        copy(1);
        if (!template()) return js;
        continue;
      }
    } else if (c === ";" && top?.kind === "for") {
      top.semicolons!++;
      if (top.semicolons === 2 && top.wrapped) out += ")";
      copy(1);
      before = c;
      if (top.semicolons === 1) {
        // An empty condition means "for ever": the guard becomes the condition.
        top.wrapped = js[afterSpace(js, i)] !== ";";
        out += top.wrapped ? "slideLoop()&&(" : "slideLoop()";
      }
      continue;
    }
    copy(1);
    before = c;
  }
  return stack.length ? js : out;
}

/** The same for every script in a slide. Data blocks such as application/json are left alone. */
export const guardScripts = (html: string): string =>
  html.replace(/(<script\b[^>]*>)([\s\S]*?)(?=<\/script)/gi, (all, tag: string, js: string) =>
    /\btype\s*=\s*["']?(?!module|text\/javascript|application\/javascript)[\w/]/i.test(tag) ? all : tag + guardLoops(js));
