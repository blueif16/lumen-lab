"use client";
// Answers come from a model, so nothing in them is trusted. Markdown is read into tokens and each token
// becomes a React element; no HTML string from the answer ever reaches the page. The only HTML set directly
// is KaTeX's own output, which escapes its input and runs with `trust: false`.
import katex from "katex";
import "katex/dist/katex.min.css";
import { Marked, type MarkedToken, type Token, type TokenizerAndRendererExtension } from "marked";
import { Fragment, memo, useMemo, type ReactNode } from "react";
import { withHelp } from "@/components/site/withHelp";

/* ---------- reading ---------- */

interface MathToken { type: "math"; raw: string; text: string; display: boolean }

// $$…$$ and \[…\] on their own; $…$ and \(…\) inside a line. As in Pandoc, a dollar sign only opens math
// when a character follows it directly, and only closes it when no digit comes after: "$5 and $10" is money.
const DISPLAY = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])/;
const INLINE = /^(?:\$(?![\s$])((?:\\[\s\S]|[^$\\\n])*?(?:\\[\s\S]|[^\s$\\]))\$(?!\d)|\\\(([\s\S]+?)\\\))/;
/** "$ x_1 $", with a space at both ends, is math too when it has something only TeX would have. */
const SPACED = /^\$ ((?=[^$\n]*[\\^_=])[^$\n]+) \$(?!\d)/;

const math = (m: RegExpExecArray | null, display: boolean): MathToken | undefined =>
  m ? { type: "math", raw: m[0], text: (m[1] ?? m[2]).trim(), display } : undefined;

const displayMath: TokenizerAndRendererExtension = {
  name: "mathBlock",
  level: "block",
  start: (src) => { const i = src.search(/\$\$|\\\[/); return i < 0 ? undefined : i; },
  tokenizer: (src) => math(DISPLAY.exec(src), true),
};
const inlineMath: TokenizerAndRendererExtension = {
  name: "mathInline",
  level: "inline",
  start: (src) => { const i = src.search(/\$|\\[([]/); return i < 0 ? undefined : i; },
  tokenizer: (src) => math(DISPLAY.exec(src), true) ?? math(INLINE.exec(src) ?? SPACED.exec(src), false),
};

const marked = new Marked({ gfm: true, extensions: [displayMath, inlineMath] });

/**
 * While an answer streams, hold back a formula that hasn't been closed yet, so the student doesn't
 * see raw TeX turn into a formula. Only a short tail is held: past that it's probably not math.
 */
export function holdOpenMath(text: string): string {
  const tail = Math.max(0, text.length - 400);
  const closed = text.slice(tail).replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`|\\\$/g, (m) => " ".repeat(m.length));
  const display = closed.split("$$");
  if (display.length % 2 === 0) return text.slice(0, tail + closed.lastIndexOf("$$"));
  const bracket = Math.max(closed.lastIndexOf("\\["), closed.lastIndexOf("\\("));
  if (bracket >= 0 && !/\\[\])]/.test(closed.slice(bracket))) return text.slice(0, tail + bracket);
  // The last line, with every finished $…$ taken out, shouldn't have an opening dollar left in it.
  const start = closed.lastIndexOf("\n") + 1;
  const line = closed.slice(start).replace(/\$\$[\s\S]*?\$\$/g, (m) => " ".repeat(m.length));
  const rest = line.replace(/\$(?![\s$])[^$]*?[^\s$]\$(?!\d)/g, (m) => " ".repeat(m.length));
  const open = rest.search(/\$(?![\s\d])/);
  return open >= 0 ? text.slice(0, tail + start + open) : text;
}

/** The same for the last line's other marks: no bullet before its text, and bold is bold from its first word. */
export function tidyTail(text: string): string {
  const start = text.lastIndexOf("\n") + 1;
  const line = text.slice(start);
  if (/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)?\s*$/.test(line)) return text.slice(0, start);
  if ((text.match(/^\s*```/gm)?.length ?? 0) % 2) return text;
  const plain = line.replace(/`[^`]*`/g, "");
  if (plain.split("**").length % 2) return text;
  return /\*\*\s*$/.test(line) ? text.slice(0, start) + line.replace(/\*\*\s*$/, "") : `${text.trimEnd().replace(/\*$/, "")}**`;
}

/* ---------- text and links ---------- */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** React escapes everything again on the way out, so decoding here is safe. */
const decode = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = dec ? parseInt(dec, 10) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/** Only full web and mail addresses. Everything else, relative links included, stays plain text. */
export function safeHref(href: string): string | null {
  try {
    const url = new URL(decode(href).trim());
    return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/* ---------- drawing ---------- */

const Math_ = memo(function Math_({ tex, display }: { tex: string; display: boolean }) {
  const html = useMemo(
    () => katex.renderToString(tex, {
      displayMode: display, throwOnError: false, trust: false, strict: "ignore", maxSize: 20, maxExpand: 500,
      errorColor: "var(--color-alert)",
    }),
    [tex, display],
  );
  return <span className={display ? "md-math-display" : "md-math"} dangerouslySetInnerHTML={{ __html: html }} />;
});

const inline = (tokens: Token[] | undefined): ReactNode => tokens?.map((t, i) => <Fragment key={i}>{draw(t)}</Fragment>);

function draw(token: Token): ReactNode {
  if (token.type === "math") {
    const t = token as unknown as MathToken;
    return <Math_ tex={t.text} display={t.display} />;
  }
  const t = token as MarkedToken;
  switch (t.type) {
    case "space":
    case "def":
      return null;
    case "paragraph":
      return <p>{inline(t.tokens)}</p>;
    case "heading":
      // An answer is a short note, so its headings are all one size.
      return <h4>{inline(t.tokens)}</h4>;
    case "text":
      return "tokens" in t && t.tokens ? inline(t.tokens) : withHelp(decode(t.text));
    case "escape":
      return t.text;
    case "strong":
      return <strong>{inline(t.tokens)}</strong>;
    case "em":
      return <em>{inline(t.tokens)}</em>;
    case "del":
      return <del>{inline(t.tokens)}</del>;
    case "codespan":
      return <code>{t.text}</code>;
    case "code":
      return <pre tabIndex={0}><code>{t.text}</code></pre>;
    case "br":
      return <br />;
    case "hr":
      return <hr />;
    case "blockquote":
      return <blockquote>{inline(t.tokens)}</blockquote>;
    case "list": {
      const items = t.items.map((item, i) => <li key={i}>{inline(item.tokens)}</li>);
      return t.ordered ? <ol start={t.start === "" ? undefined : t.start}>{items}</ol> : <ul>{items}</ul>;
    }
    case "checkbox":
      return t.checked ? "☑ " : "☐ ";
    case "table":
      return (
        <div className="md-table">
          <table>
            <thead><tr>{t.header.map((c, i) => <th key={i} style={{ textAlign: c.align ?? undefined }}>{inline(c.tokens)}</th>)}</tr></thead>
            <tbody>
              {t.rows.map((row, r) => (
                <tr key={r}>{row.map((c, i) => <td key={i} style={{ textAlign: c.align ?? undefined }}>{inline(c.tokens)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "link": {
      const href = safeHref(t.href);
      return href ? <a href={href} target="_blank" rel="noopener noreferrer">{inline(t.tokens)}</a> : inline(t.tokens);
    }
    case "image":
      // Loading it would tell another server about the student. The description is enough.
      return decode(t.text);
    case "html":
      return /^<br\s*\/?>$/i.test(t.raw.trim()) ? <br /> : t.raw;
    default:
      return (token as Token).raw;
  }
}

/** Only the last block changes while an answer streams, so the ones above it aren't drawn again. */
const Block = memo(function Block({ token }: { token: Token }) {
  return draw(token);
}, (a, b) => a.token.type === b.token.type && a.token.raw === b.token.raw);

export function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const tokens = useMemo(() => marked.lexer(streaming ? tidyTail(holdOpenMath(text)) : text), [text, streaming]);
  return <div className="md">{tokens.map((t, i) => <Block key={i} token={t} />)}</div>;
}
