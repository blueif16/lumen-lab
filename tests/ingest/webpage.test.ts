import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { isArticle } from "../../lib/ingest/article";
import { readWebPage } from "../../lib/ingest/webpage";
import { linkIn, readLink, readMaterial } from "../../lib/ingest/material-file";
import { readText } from "../../lib/ingest/text";
import { makeDocx, p } from "../fixtures/make-docx";

const BODY = "The sea climbs up the beach twice a day and falls back again, because the Moon pulls the water on the near side harder than the Earth under it. ".repeat(5);
/** An article the way sites wrap it: menus, a cookie notice, a share bar, a sidebar and links to other pages around it. */
const PAGE = `<!doctype html><html lang="en"><head><title>How tides work | The Harbour Post</title><meta property="og:title" content="How tides work"><style>p{color:red}</style></head><body>
<a class="skip-link" href="#x">Jump to content</a><header><div>The Harbour Post</div><nav><ul><li><a>Home</a></li><li><a>News</a></li></ul></nav></header>
<div class="cookie-banner"><p>We use cookies to make this page better for you and for our partners, and you can say no to that at any time.</p></div>
<div id="wrap"><div class="layout"><div class="content"><h1>How tides work</h1><div class="share-buttons">Share on X</div>
<p>${BODY}</p><h2>Why twice<span class="mw-editsection">[edit]</span></h2><p>Water is H<sub>2</sub>O.<sup class="reference"><a>[12]</a></sup> The pull falls with r<sup>2</sup> and the bulge is e<sup>ix</sup>.</p>
<ul><li>One bulge is near.<ul><li>It is the larger one.</li></ul></li><li>One is far.</li></ul>
<table><tr><th>Place</th><th>Range</th></tr><tr><td>Fundy</td><td>16 m</td></tr></table>
<figure><img src="x.png" alt="x"><figcaption>The Moon and two bulges.</figcaption></figure>
<p>So <math><semantics><mrow><mfrac><mi>a</mi><mi>b</mi></mfrac></mrow><annotation encoding="application/x-tex">{\\displaystyle \\frac{a}{b}}</annotation></semantics></math> grows,
and <math><mfrac><mrow><mi>f</mi><mo stretchy="false">(</mo><mi>x</mi><mo stretchy="false">)</mo></mrow><msup><mi>h</mi><mn>2</mn></msup></mfrac><mo>=</mo><msqrt><mi>y</mi></msqrt></math> too.</p>
<div style="display:none">Hidden words that nobody sees on the page at all.</div><pre>tide = 12
  hours</pre>
<div class="chart">${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep"].map((m) => `<div>${m}</div>`).join("")}</div>
<h2>See also</h2><ul><li><a>Boats</a></li><li><a>Moons</a></li></ul></div>
<div class="right"><h3>Most read</h3><ul><li><a>Ten beaches</a></li></ul></div></div></div><footer>© The Harbour Post</footer></body></html>`;

describe("a web page", () => {
  it("gives its running text without the menu, the notices and what else stands around it", () => {
    const d = readWebPage(PAGE);
    expect(d).toMatchObject({ title: "How tides work", pages: null });
    expect(d.blocks.map((b) => `${"#".repeat(b.level)}${b.text}`)).toEqual([
      BODY.trim(), "#Why twice", "Water is H_2O. The pull falls with r^2 and the bulge is e^{ix}.", "• One bulge is near.\n• It is the larger one.\n• One is far.",
      "Place | Range\nFundy | 16 m", "[picture: The Moon and two bulges.]", "So $\\frac{a}{b}$ grows, and (f(x))/(h^2) = √(y) too.", "tide = 12\n  hours",
    ]);
  });

  it("finds the text of a page without a single tag that says where it is", () => {
    const d = readWebPage(`<table><tr><td><a>Home</a><br><a>All essays</a></td><td><font>${BODY}<br><br>${BODY}</font></td></tr></table>`);
    expect(d.blocks.map((b) => b.text)).toEqual([BODY.trim(), BODY.trim()]);
    expect(readWebPage("").blocks).toEqual([]);
    expect(readWebPage("<html><head><title>App</title></head><body><div id=root></div></body></html>")).toMatchObject({ title: "App", blocks: [] });
  });

  it.each([
    ["a wrapper named after its sidebar", `<div class="content-sidebar-wrap">§</div>`], ["a subject that sounds like sharing", `<div class="lesson social-studies">§</div>`],
    ["one form around everything", `<form id="aspnetForm">§</form>`], ["a body that says comments are open", `<body class="post has-comments has-sidebar"><div class="has-sidebar">§</div></body>`],
  ])("isn't lost to %s", (_, wrap) => {
    const page = `${wrap.replace("§", `<p>${BODY}</p><p>${BODY}</p><div class="sidebar"><p>Ten beaches you should see before you are old.</p></div>`)}<div class="comments"><p>${"I was there, and it was cold and wet. ".repeat(60)}</p></div>`;
    expect(readWebPage(page).blocks.map((b) => b.text)).toEqual([BODY.trim(), BODY.trim()]);
  });

  it("keeps a word that explains itself when it's pressed, and no other button", () => {
    const page = `<p>${BODY}</p><p>One item of <span><button><dfn>data</dfn></button><span hidden role="definition">Facts and figures.</span></span> among many.</p><p><button>Copy link</button></p>`;
    expect(readWebPage(page).blocks.map((b) => b.text)).toEqual([BODY.trim(), "One item of data among many."]);
  });

  it("is refused, and breaks nothing, when its boxes stand in each other without end", () => {
    expect(() => readWebPage(`${"<div>".repeat(20_000)}x`)).toThrow("nested too deep");
  });

  it("takes no longer for a file that opens a thousand things and closes none", () => {
    const start = performance.now();
    for (const mark of ["<!--", "<script", "<a ", "![", "[a](", "**a "]) { isArticle(mark.repeat(20_000)); readText(mark.repeat(20_000)); }
    readText(`Tides${" ".repeat(200_000)}rise.`);
    // It was minutes for some of these. The bound is wide because this machine can be busy.
    expect(performance.now() - start).toBeLessThan(20_000);
  }, 60_000);

  it("is told from slides", () => {
    expect(isArticle(PAGE)).toBe(false); // hardly a page of text
    const long = PAGE.replace(BODY, BODY.repeat(5));
    expect(isArticle(long)).toBe(true);
    expect(isArticle(long.replace('class="content"', 'class="reveal"'))).toBe(false);
    expect(isArticle(`<p>${"潮汐是海水的涨落，由月球和太阳的引力引起。".repeat(90)}</p>`)).toBe(true);
    for (const f of ["samples/heart-deck.html", "samples/vla-deck.html", "tests/fixtures/tides-deck.html", "tests/fixtures/tides-scroll.html", "tests/fixtures/one-slide-deck.html"]) expect(isArticle(fs.readFileSync(path.resolve(f), "utf8")), f).toBe(false);
  });
});

describe("the one door for files and links", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  it("goes by what is in a file and not by its name", async () => {
    expect(await readMaterial(await makeDocx({ body: p("Words.") }), "notes.pdf")).toMatchObject({ form: "docx" });
    expect(await readMaterial(bytes(PAGE), "download", "text/html; charset=utf-8")).toMatchObject({ form: "web", doc: { title: "How tides work" } });
    expect(await readMaterial(bytes("# Tides\n\nThey rise."), "tides.md")).toMatchObject({ form: "markdown", doc: { title: "Tides" } });
    expect(await readMaterial(bytes("They rise, and a < b here."), "tides.txt")).toMatchObject({ form: "text" });
    expect((await readMaterial(new Uint8Array([0xff, 0xfe, ...Buffer.from("Gezeiten für alle.", "utf16le")]), "a.txt")).doc.blocks[0].text).toBe("Gezeiten für alle.");
    for (const bad of [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0]), new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4])]) await expect(readMaterial(bad, "x.txt")).rejects.toThrow(/not something to read|old Word file/);
  });

  it("knows a link from a topic, and never opens an address inside our own network", async () => {
    expect(linkIn(" https://example.org/a?b=1 ")?.href).toBe("https://example.org/a?b=1");
    expect(linkIn("example.org/notes")?.href).toBe("https://example.org/notes");
    for (const no of ["how tides work", "tides", "file:///etc/passwd", "javascript:alert(1)", "http://localhost:3111", "1.5"]) expect(linkIn(no), no).toBeNull();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const inside of ["http://127.0.0.1:3111/", "http://169.254.169.254/latest/meta-data", "http://10.0.0.1/"]) await expect(readLink(new URL(inside))).rejects.toThrow("not a public address");
  });
});
