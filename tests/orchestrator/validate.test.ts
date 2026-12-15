import { describe, expect, it } from "vitest";
import { fallbackSlide } from "../../lib/agents/fallback";
import { checkSlide, escapeHtml, textBlocks } from "../../lib/validate";

const TITLE = "Why cells stay small";
const wrap = (inner: string, attrs = 'class="concept_bullets"') =>
  `<section data-slide ${attrs}><h1>${TITLE}</h1>${inner}</section>`;
const asked = { title: TITLE, template: "concept_bullets" } as const;
const problems = (raw: string, title: string | null = TITLE, truncated = false) =>
  checkSlide(raw, { ...asked, title, truncated }).issues.map((i) => i.message);

describe("checkSlide", () => {
  it("accepts a plain slide and reads its summary and heading", () => {
    const html = wrap("<p>Text</p>");
    const noted = html.replace("</section>", "\n<!-- summary: A cube of side 2\n has ratio 3. --></section>");
    expect(checkSlide(noted, asked)).toEqual({
      html, issues: [], summary: "A cube of side 2 has ratio 3.", heading: TITLE, template: "concept_bullets",
    });
  });

  it.each([
    ["a code fence", (h: string) => `\`\`\`html\n${h}\n\`\`\``],
    ["a lead-in and a sign-off", (h: string) => `Here is the <b>slide</b>:\n\n${h}\n\nI hope this helps.`],
    ["a whole page", (h: string) => `<!doctype html><html><head><title>x</title></head><body>${h}</body></html>`],
  ])("cuts the slide out of %s", (_name, around) => {
    const html = wrap('<div><section class="inner">x</section></div><p title="</section>">y</p>');
    expect(checkSlide(around(html), asked)).toMatchObject({ html, issues: [] });
  });

  it("adds data-slide and the template's class when the model left them out", () => {
    const rest = `<h1>${TITLE}</h1></section>`;
    const want = { html: `<section data-slide class="concept_bullets">${rest}`, issues: [] };
    expect(checkSlide(`<section class="slide">${rest}`, asked)).toMatchObject(want);
    expect(checkSlide(`<section data-slide class='TEMPLATE'>${rest}`, asked)).toMatchObject(want);
    expect(checkSlide(`<section data-slide>${rest}`, asked).html).toBe(`<section class="concept_bullets" data-slide>${rest}`);
    expect(checkSlide(`<section data-slide class="comparison">${rest}`, asked)).toMatchObject({ template: "comparison", issues: [] });
    expect(checkSlide(`<section data-slide>${rest}`, { title: TITLE, template: null }).issues[0].message).toMatch(/no template class/);
  });

  it("finds missing, unclosed, cut-off and repeated slides", () => {
    expect(problems("Sorry, no.")[0]).toMatch(/no <section data-slide>/);
    expect(problems(wrap("<p>x").replace("</section>", ""))[0]).toMatch(/cut off/);
    expect(problems(wrap("<p>x</p>"), TITLE, true)[0]).toMatch(/cut off/);
    expect(problems(wrap("") + wrap(""))[0]).toMatch(/more than one slide/);
    expect(problems(wrap("<section data-slide></section>"))[0]).toMatch(/slide inside the slide/);
  });

  it("needs the title, but not its exact punctuation, case or markup", () => {
    expect(problems(wrap(""), "Something else")[0]).toMatch(/doesn't show its title/);
    expect(problems(wrap(""), "why cells stay small?")).toEqual([]);
    expect(problems("<section data-slide><h1>P&amp;L: <em>what</em> it says</h1></section>", "P&L: what it says")).toEqual([]);
    expect(problems("<section data-slide><h1>贝叶斯公式</h1></section>", "贝叶斯公式")).toEqual([]);
    expect(problems("<section data-slide><h1>Mine</h1></section>", null)).toEqual([]);
  });

  it("has a size limit", () => {
    expect(problems(wrap(`<p>${"x".repeat(61 * 1024)}</p>`))[0]).toMatch(/limit is 60 KB/);
  });

  it.each([
    ["<iframe srcdoc='x'></iframe>"], ["<form><input></form>"], ["<base href='#'>"], ["<meta charset=utf-8>"], ["<object></object>"],
    ["<embed>"], ["<link rel=stylesheet>"],
    ['<img src="https://a.example/x.png">'], ['<img src="//a.example/x.png">'], ['<img src="cell.png">'], ['<a href="https://a.example">x</a>'],
    ['<svg><image xlink:href="https://a.example/x.svg"/></svg>'], ['<p style="background:url(https://a.example/x.png)">x</p>'],
    ['<style>@import "x.css";</style>'], ["<style>p{background:url('http://a.example/x')}</style>"],
    ["<script src='x.js'></script>"], ["<script>fetch('/x')</script>"], ["<script>new WebSocket('ws://x')</script>"],
    ["<script>navigator.sendBeacon('/x')</script>"], ["<script>import('x')</script>"], ["<script>new Image().src = 'https://a.example/'</script>"],
    ["<script>let a = ;</script>"], ["<button onclick='go('>x</button>"], ["<script type=module>let a</script>"],
  ])("refuses %s", (inner) => expect(problems(wrap(inner))).toHaveLength(1));

  it.each([
    ['<svg xmlns="http://www.w3.org/2000/svg"><title>t</title><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/><use href="#g"/></svg>'],
    ['<img src="data:image/png;base64,AAAA">'], ["<p>Visit https://example.com to see HTTP. Then call fetch().</p>"],
    ["<script>document.createElementNS('http://www.w3.org/2000/svg', 'rect')</script>"],
    ["<input type=range oninput='this.nextSibling.textContent = this.value'><output></output>"],
    ["<style>.x{color:var(--primary)}</style><script type='application/json'>{not js}</script>"],
  ])("allows %s", (inner) => expect(problems(wrap(inner))).toEqual([]));
});

describe("check questions", () => {
  const quiz = (...options: [string, boolean][]) => problems(wrap(
    `<div class="options">${options.map(([t, right]) => `<details${right ? ' class="right"' : ""}><summary>${t}</summary><p>Why.</p></details>`).join("")}</div>`,
    'class="check_question"',
  ));
  it("have one right option", () => {
    expect(quiz(["A", false], ["B", true], ["C", false])).toEqual([]);
    expect(quiz(["A", false], ["B", false])[0]).toMatch(/None has it/);
    expect(quiz(["A", true], ["B", true])[0]).toMatch(/2 have it/);
  });
  it("have no two options that say the same", () => {
    expect(quiz(["It  halves", false], ["B", false], ["It halves", true])).toEqual([expect.stringMatching(/say the same: "It halves"/)]);
  });
  it("get their options shuffled, the same way every time, with nothing lost", () => {
    const at: number[] = [];
    for (let i = 0; i < 40; i++) {
      const raw = wrap(`<div class="options">\n<details><summary>w${i}</summary><p>a</p></details>\n<details class="right"><summary>r${i}</summary></details>
        <details><summary>x${i}</summary></details>\n<details><summary>y${i}</summary></details>\n</div><p>after</p>`, 'class="check_question"');
      const { html, issues } = checkSlide(raw, asked);
      expect(issues).toEqual([]);
      expect([...html].sort()).toEqual([...raw].sort());
      expect(html).toContain("<p>after</p></section>");
      expect(checkSlide(html, asked).html).toBe(html);
      at.push([...html.matchAll(/<details([^>]*)>/g)].findIndex((m) => m[1].includes("right")));
    }
    for (const place of [0, 1, 2, 3]) expect(at.filter((x) => x === place).length).toBeGreaterThan(3);
  });
  it("can be open, with one answer to reveal", () => expect(quiz(["Show the answer", false])).toEqual([]));
});

describe("scripts", () => {
  const checked = (inner: string) => checkSlide(wrap(inner), asked).html;

  it("get their own scope, so their names can't collide with the page's", () => {
    expect(checked("<script>const top = 1; // last</script>")).toContain("<script>(() => {\nconst top = 1; // last\n})();</script>");
  });
  it("keep their functions reachable for inline handlers", () => {
    const html = checked('<button onclick="go()">x</button><script>const top = 1; function go() {}</script>');
    expect(html).toContain("<script>{\nconst top = 1; function go() {}\n}</script>");
  });
  it("are wrapped once, and left alone when they share names with each other", () => {
    const once = checked("<script>let a = 1</script>");
    expect(checkSlide(once, asked).html).toBe(once);
    const two = "<script>let a = 1</script><script>a++</script>";
    expect(checked(two)).toBe(wrap(two));
  });
  it("leaves data alone", () => {
    const data = '<script type="application/json">{"a":1}</script>';
    expect(checked(data)).toBe(wrap(data));
  });
});

describe("text", () => {
  it("reads the words block by block, without code", () => {
    expect(textBlocks('<h1>A <b>b</b></h1><ul><li>one</li><li>two</li></ul><style>x{}</style><svg><title>t</title><text>label</text></svg><script>1</script>'))
      .toEqual(["A b", "one", "two", "label"]);
  });
  const FLOW = `<div class="flow"><div class="box" id="rain"><b>Rain</b></div><div class="group" id="cellar"><h3>In the cellar</h3>
    <div class="box key" id="tank"><b>Tank</b><small>holds 2000 litres</small></div></div>
    <ul class="arrows"><li data-from="rain" data-to="tank">down the gutter</li><li data-from="tank" data-to="cellar"></li><li data-from="tank" data-to="gone">lost</li></ul></div>`;
  it("says what the arrows between boxes connect, because the page draws them", () => {
    expect(textBlocks(FLOW)).toEqual(["Rain", "In the cellar", "Tank: holds 2000 litres", "Rain → Tank: down the gutter", "Tank → In the cellar", "lost"]);
  });
  it("puts the arrows on the plain slide only when there is nothing else to read", () => {
    const made = (rest: string) => textBlocks(fallbackSlide({ title: "Rain", text: null, parentLabel: "3", brokenHtml: `<section data-slide><h1>Rain</h1>${FLOW}${rest}</section>` })!.html);
    expect(made("")).toEqual(["Rain", "Rain → Tank: down the gutter", "Tank → In the cellar", "lost", "From slide 3"]);
    expect(made("<p>First point.</p><p>Second point.</p>")).toEqual(["Rain", "First point.", "Second point.", "From slide 3"]);
  });
  it("escapes", () => expect(escapeHtml(`<a b="c">&'`)).toBe("&lt;a b=&quot;c&quot;&gt;&amp;&#39;"));
});

describe("fallbackSlide", () => {
  const base = { title: `<b>"Salt" & water</b>`, text: "Water moves **in**. The cell < swells & bursts.", parentLabel: "3.a" };

  it("uses the given text when nothing readable was written, and escapes everything", () => {
    const { html } = fallbackSlide({ ...base, brokenHtml: "<section data-slide><h1>x" })!;
    expect(html).toContain("<h1>&lt;b&gt;&quot;Salt&quot; &amp; water&lt;/b&gt;</h1>");
    expect(html).toContain("<li><p>Water moves in.</p></li><li><p>The cell &lt; swells &amp; bursts.</p></li>");
    expect(html).toContain("From slide 3.a");
    expect(checkSlide(html, { title: base.title, template: null }).issues).toEqual([]);
  });

  it("keeps the words the student would have read, without labels and code", () => {
    const broken = wrap(`<div class="body"><svg><text>label</text></svg><ul class="points"><li><h3>One</h3><p>First &lt;i&gt; point.</p></li>
      <li><h3>Two</h3><p>Second point.</p></li></ul></div><p class="source">第 3 页</p><script>let a = ;</script>`);
    const { html } = fallbackSlide({ ...base, brokenHtml: broken })!;
    expect(textBlocks(html)).toEqual([base.title, "First <i> point.", "Second point.", "第 3 页"]);
    expect(html).toContain("First &lt;i&gt; point.");
    expect(html).not.toContain("script");
  });

  it("gives up when there is nothing a student could read", () =>
    expect(fallbackSlide({ ...base, text: null, brokenHtml: "<section data-slide><h1>x" })).toBeNull());
});
