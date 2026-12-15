import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { holdOpenMath, Markdown, safeHref, tidyTail } from "../../components/deck/Markdown";

const html = (text: string, streaming = false) => renderToStaticMarkup(<Markdown text={text} streaming={streaming} />);
/** Every tag and attribute that really exists in the output; escaped text doesn't count. */
const tags = (out: string) => [...out.matchAll(/<([a-z0-9]+)([^>]*)>/gi)].map((m) => ({ name: m[1].toLowerCase(), attrs: m[2] }));

describe("hostile answers", () => {
  const attacks = [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    "hello <svg/onload=alert(1)> there",
    '<iframe src="javascript:alert(1)"></iframe>',
    "<a href=\"javascript:alert(1)\">x</a>",
    "<style>body{display:none}</style>",
    "<div onclick='alert(1)'>\n\n**bold**\n\n</div>",
    "[x](javascript:alert(1))",
    "[x](JaVaScRiPt:alert(1))",
    "[x](java&#115;cript:alert(1))",
    "[x](&#x6A;avascript:alert(1))",
    "[x](java\tscript:alert(1))",
    "[x](data:text/html,<script>alert(1)</script>)",
    "[x](vbscript:msgbox(1))",
    "[x](//evil.example/a)",
    "[x](/api/sessions)",
    "<javascript:alert(1)>",
    "[x]: javascript:alert(1)\n\n[x]",
    "[x](https://ok.example \"\\\" onmouseover=alert(1) \\\"\")",
    "![a](https://tracker.example/p.png)",
    '![a" onerror="alert(1)](x)',
    "`<script>alert(1)</script>`",
    "```html\n</code></pre><script>alert(1)</script>\n```",
    "```\"><img src=x onerror=alert(1)>\ncode\n```",
    "&lt;script&gt;alert(1)&lt;/script&gt;",
    "| <img src=x onerror=alert(1)> |\n| --- |\n| <script>alert(1)</script> |",
    "$\\href{javascript:alert(1)}{x}$",
    "$\\url{javascript:alert(1)}$",
    "$\\includegraphics{https://tracker.example/p.png}$",
    "$\\htmlStyle{position:fixed}{x} \\htmlData{a=b}{y} \\htmlClass{md}{z} \\htmlId{q}{w}$",
    "$$<img src=x onerror=alert(1)>$$",
    "$\\text{<script>alert(1)</script>}$",
    "$\\unknown{<img src=x onerror=alert(1)>}$",
  ];

  it.each(attacks)("%s", (attack) => {
    for (const streaming of [false, true]) {
      for (const { name, attrs } of tags(html(attack, streaming))) {
        expect(["script", "img", "iframe", "style", "object", "embed", "form", "input", "link", "base", "meta"]).not.toContain(name);
        // Attribute values are quoted, so what is left after removing them is only names.
        const names = attrs.replace(/="[^"]*"/g, "");
        expect(names).not.toMatch(/\bon\w+/i);
        const href = /\bhref="([^"]*)"/.exec(attrs)?.[1];
        if (href !== undefined) expect(href).toMatch(/^(https?|mailto):/);
        expect(/\bstyle="([^"]*)"/.exec(attrs)?.[1] ?? "").not.toMatch(/position:\s*fixed|url\(/i);
        expect(attrs).not.toMatch(/\bsrc=/);
      }
    }
  });

  it("caps sizes, so a formula can't cover the page", () => {
    expect(html("$\\rule{9999em}{9999em}$")).not.toContain("9999em\"");
    expect(html("$\\rule{9999em}{9999em}$")).toMatch(/width:20em/);
  });

  it("survives macro bombs and broken TeX", () => {
    expect(html("$\\def\\a{\\a\\a}\\a$")).toContain("katex-error");
    expect(html("$\\frac{1$ and more")).toContain("and more");
  });
});

describe("links", () => {
  it("opens full web addresses in a new tab without handing over this page", () => {
    expect(html("[docs](https://example.com/a?b=1&c=2)")).toBe(
      '<div class="md"><p><a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">docs</a></p></div>',
    );
    expect(safeHref("mailto:a@example.com")).toBe("mailto:a@example.com");
    expect(safeHref("#top")).toBeNull();
  });
});

describe("ordinary answers", () => {
  it("draws the usual blocks", () => {
    const out = html("## Why\n\nA **bold** and *soft* `x<1` &amp; more<br>next\n\n1. one\n2. two\n\n> note\n\n| a | b |\n|:--|--:|\n| 1 | 2 |");
    for (const part of ["<h4>Why</h4>", "<strong>bold</strong>", "<em>soft</em>", "<code>x&lt;1</code> &amp; more<br/>next",
      "<ol start=\"1\"><li>one</li><li>two</li></ol>", "<blockquote><p>note</p></blockquote>", '<td style="text-align:right">2</td>']) {
      expect(out).toContain(part);
    }
  });

  it.each(["$x_1$", "\\(x_1\\)", "$ x_1 $", "$$\nx_1\n$$", "\\[x_1\\]", "so $$x_1$$ holds"])("draws %s as math", (text) => {
    expect(html(text)).toContain('class="katex"');
  });

  it("leaves money alone", () => {
    const out = html("It costs $5 and $10, or $5-$10.");
    expect(out).toBe('<div class="md"><p>It costs $5 and $10, or $5-$10.</p></div>');
  });

  it("doesn't let underscores and stars inside math turn into emphasis", () => {
    const out = html("$a_1 * b_1 * c_1$ and $\\mathbf{w}_i$");
    expect(out).not.toContain("<em>");
    expect(out.match(/class="katex"/g)).toHaveLength(2);
  });
});

describe("holding back an open formula while streaming", () => {
  it.each([
    ["so $\\frac{1}{", "so "],
    ["so $$\\frac{1}{2}", "so "],
    ["so \\(x", "so "],
    ["$a$ then $b", "$a$ then "],
    ["$a$ then $b$", "$a$ then $b$"],
    ["$$a$$ then", "$$a$$ then"],
    ["it costs $5 today", "it costs $5 today"],
    ["run `echo $HOME` now", "run `echo $HOME` now"],
    ["```\n$HOME\n", "```\n$HOME\n"],
  ])("%j", (text, shown) => {
    expect(holdOpenMath(text)).toBe(shown);
  });

  it("never shows half a formula, whatever the cut", () => {
    const full = "The slope is $\\sigma'(x) = \\sigma(x)(1-\\sigma(x))$, so\n\n$$\\prod_{i=1}^{n} \\sigma'(x_i) \\le 4^{-n}$$\n\nand it shrinks.";
    for (let i = 0; i <= full.length; i++) {
      const out = html(full.slice(0, i), true).replace(/<annotation[\s\S]*?<\/annotation>/g, "");
      expect(out).not.toContain("katex-error");
      expect(out.replace(/<[^>]*>/g, "")).not.toMatch(/\\(sigma|prod|le)\b/);
    }
  });
});

describe("the last line while streaming", () => {
  it.each([
    ["one\n- ", "one\n"], ["one\n- two\n2", "one\n- two\n2"], ["one\n2. ", "one\n"], ["## ", ""],
    ["at most **0.2", "at most **0.2**"], ["at most **0.25*", "at most **0.25**"], ["at most **0.25**", "at most **0.25**"],
    ["at most **", "at most "], ["`a ** b` and", "`a ** b` and"], ["```\na ** b", "```\na ** b"],
  ])("%j", (text, shown) => {
    expect(tidyTail(text)).toBe(shown);
  });
});
