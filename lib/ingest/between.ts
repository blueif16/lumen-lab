// Taking out what stands between two marks, such as comments or scripts, in one pass over the text. A pattern does it in one
// line, but on a file with many marks that open and none that close it starts over at each of them, which keeps the whole
// server busy for minutes. Nothing but strings in and out: the import box uses it too.

/** `text` without what stands from each `open` to its `close`. What never closes goes to the end. `put`: what takes its place. */
export function withoutBetween(text: string, open: string, close: string, put: (inside: string) => string = () => ""): string {
  let out = "", from = 0;
  for (;;) {
    const start = text.indexOf(open, from);
    if (start < 0) return from ? out + text.slice(from) : text;
    const end = text.indexOf(close, start + open.length);
    out += text.slice(from, start) + put(text.slice(start + open.length, end < 0 ? text.length : end));
    if (end < 0) return out;
    from = end + close.length;
  }
}

/** `html` without these elements and all that is in them. One that never closes stays. */
export function withoutElements(html: string, names: string[]): string {
  // Only a to z: in some languages a small letter takes more places than its capital, and then the places here wouldn't be those there.
  const lower = html.replace(/[A-Z]+/g, (s) => s.toLowerCase());
  const never = new Set<string>();
  let out = "", from = 0;
  for (const m of html.matchAll(new RegExp(`<(${names.join("|")})(?![\\w-])`, "gi"))) {
    const name = m[1].toLowerCase();
    if (m.index < from || never.has(name)) continue;
    const end = lower.indexOf(`</${name}`, m.index);
    if (end < 0) { never.add(name); continue; }
    out += `${html.slice(from, m.index)} `;
    const after = html.indexOf(">", end);
    from = after < 0 ? html.length : after + 1;
  }
  return out + html.slice(from);
}
