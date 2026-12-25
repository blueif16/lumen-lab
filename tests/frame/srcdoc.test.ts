import { readFileSync } from "node:fs";
import { parse, type DefaultTreeAdapterTypes as T } from "parse5";
import { describe, expect, it } from "vitest";
import { parseFrameMessage } from "../../lib/slide-kit/messages";
import { buildSrcdoc, framePolicy, type FrameConfig } from "../../lib/slide-kit/srcdoc";
import { SLIDE_TEMPLATES_MD } from "../../lib/slide-kit/templates";
import { DEFAULT_TOKENS, GAME_TEMPLATES, TEMPLATES } from "../../lib/types";

const config: FrameConfig = { token: "t0k3n", origin: "http://localhost:3000", source: "generated", interactive: true };
const build = (html: string, title = "A title", over: Partial<FrameConfig> = {}) => buildSrcdoc({ html, title, tokens: DEFAULT_TOKENS }, { ...config, ...over });

type El = T.Element;
function elements(node: T.Node, name: string, found: El[] = []): El[] {
  if ("tagName" in node && node.tagName === name) found.push(node);
  if ("childNodes" in node) node.childNodes.forEach((c) => elements(c, name, found));
  return found;
}
const attrs = (el: El) => Object.fromEntries(el.attrs.map((a) => [a.name, a.value]));
const text = (el: El) => el.childNodes.map((c) => ("value" in c ? c.value : "")).join("");

describe("buildSrcdoc", () => {
  it.each([
    ["a plain slide", "<section data-slide><h1>Hi</h1></section>", "A title"],
    ["closing tags", "</script></style></title></head></body></html></iframe><section>Hi</section>", "A title"],
    ["an open comment", "<!-- <section>", "A title"],
    ["an open attribute", '<img alt="', "A title"],
    ["an open script", "<script>", "A title"],
    ["a quote in the title", "<section>Hi</section>", `"><script>parent.x = 1</script><img src='x' onerror='1'>`],
    ["a closing tag in the title", "<section>Hi</section>", "</title></head><script>1</script>&quot;"],
    ["a second policy", '<meta http-equiv="Content-Security-Policy" content="default-src *">', "A title"],
    ["template syntax", "<section>$& $1 $` ${x}</section>", "$& $1"],
  ])("puts our head first and whole: %s", (_, html, title) => {
    const doc = parse(build(html, title));
    const metas = elements(doc, "meta").map(attrs);
    expect(metas[1]).toEqual({ "http-equiv": "Content-Security-Policy", content: framePolicy("generated", config.origin) });
    const [first] = elements(doc, "script").map(attrs);
    expect(first.src).toBe("http://localhost:3000/slide-frame/runtime.js");
    expect(JSON.parse(first["data-config"])).toEqual(config);
    expect(text(elements(doc, "title")[0])).toBe(title);
    expect(text(elements(doc, "style")[0])).toContain("--bg:#fbfaf5");
  });

  it("keeps a full document's own html, head and body", () => {
    const doc = parse(build('\uFEFF<!DOCTYPE html><html lang="zh" class="deck"><head><style>.deck{color:red}</style></head><body class="dark" style="margin:9px"><p>Hi</p></body></html>', "T", { source: "upload" }));
    expect(attrs(elements(doc, "html")[0])).toEqual({ lang: "zh", class: "deck" });
    expect(attrs(elements(doc, "body")[0])).toEqual({ class: "dark", style: "margin:9px" });
    expect(elements(elements(doc, "head")[0], "style").map(text)).toContain(".deck{color:red}");
  });

  it("gives an uploaded slide none of the kit's styles", () => {
    const html = build("<p>Hi</p>", "T", { source: "upload" });
    expect(html).not.toContain("slide.css");
    expect(html).not.toContain(":root");
  });

  it("loads KaTeX only when there could be maths", () => {
    expect(build("<p>Plain</p>")).not.toContain("katex");
    for (const maths of ["$x$", "\\(x\\)", "\\[x\\]"]) expect(build(`<p>${maths}</p>`)).toContain("katex.js");
  });

  it("allows no host at all for a generated slide, apart from our own folder", () => {
    const policy = framePolicy("generated", config.origin);
    expect(policy).toContain("default-src 'none'");
    expect(policy.match(/https?:\S*/g)!.every((u) => u.startsWith("http://localhost:3000/slide-frame/"))).toBe(true);
    for (const source of ["upload", "generated"] as const) {
      expect(framePolicy(source, config.origin)).not.toMatch(/connect-src|frame-src|worker-src|object-src|unsafe-eval|script-src[^;]*https: /);
      expect(framePolicy(source, config.origin)).toContain("form-action 'none'");
    }
  });
});

describe("parseFrameMessage", () => {
  const ok = { token: "t", type: "select", selection: { kind: "region", bbox: [0.1, 0.2, 0.3, 0.4], text: "hi" } };
  it("passes our own messages", () => {
    expect(parseFrameMessage(ok, "t")).toEqual({ type: "select", selection: ok.selection });
    expect(parseFrameMessage({ token: "t", type: "select", selection: null }, "t")).toEqual({ type: "select", selection: null });
    expect(parseFrameMessage({ token: "t", type: "key", key: "ArrowRight" }, "t")).toEqual({ type: "key", key: "ArrowRight" });
    expect(parseFrameMessage({ token: "t", type: "band", bbox: null }, "t")).toEqual({ type: "band", bbox: null });
  });
  it("rebuilds what it passes", () => {
    const m = parseFrameMessage({ ...ok, extra: 1, selection: { ...ok.selection, bbox: [-3, 0.2, 7, 0.4], text: "x".repeat(9000), more: 2 } }, "t");
    expect(m).toEqual({ type: "select", selection: { kind: "region", bbox: [0, 0.2, 1, 0.4], text: "x".repeat(8000) } });
    expect(parseFrameMessage({ token: "t", type: "report", ok: true, ms: 12.4, issues: [{ kind: "weird", message: "m".repeat(999) }, { message: 3 }, null] }, "t"))
      .toEqual({ type: "report", report: { ok: false, ms: 12, issues: [{ kind: "error", message: "m".repeat(300) }] } });
  });
  it.each([
    null, 7, "select", [], {}, { ...ok, token: "other" }, { ...ok, token: undefined }, { ...ok, type: "evil" }, { ...ok, selection: undefined },
    { ...ok, selection: { ...ok.selection, kind: "slide" } }, { ...ok, selection: { ...ok.selection, text: 3 } },
    { ...ok, selection: { ...ok.selection, bbox: [0, 0, NaN, 1] } }, { ...ok, selection: { ...ok.selection, bbox: [0.5, 0, 0.5, 1] } },
    { ...ok, selection: { ...ok.selection, bbox: "0011" } }, { token: "t", type: "key", key: "" }, { token: "t", type: "key", key: "x".repeat(21) },
    { token: "t", type: "key", key: 13 }, { token: "t", type: "report", issues: "none", ms: 1 }, { token: "t", type: "report", issues: [], ms: Infinity },
  ])("drops %j", (message) => expect(parseFrameMessage(message, "t")).toBe(null));
});

describe("game.js", () => {
  const scripts = (html: string, over?: Partial<FrameConfig>) =>
    elements(parse(build(html, "A title", over)), "script").map((el) => attrs(el)).filter((a) => a.src).map((a) => ({ file: a.src.split("/").at(-1), waits: "defer" in a || "async" in a }));
  it("comes with every game, before the runtime, which takes it away from the slide", () => {
    for (const name of GAME_TEMPLATES) {
      expect(scripts(`<section data-slide class="${name}"><h1>Hi</h1></section>`).slice(0, 2), name).toEqual([{ file: "game.js", waits: false }, { file: "runtime.js", waits: false }]);
    }
  });
  it("isn't loaded for anything else, nor for a teacher's slide", () => {
    const named = '<section data-slide class="concept_bullets"><p>The class game_order is for games.</p></section>';
    expect(scripts(named).map((s) => s.file)).toEqual(["runtime.js"]);
    expect(scripts('<section data-slide class="game_order"></section>', { source: "upload" }).map((s) => s.file)).toEqual(["runtime.js"]);
  });
});

describe("scene.js", () => {
  const files = (html: string, over?: Partial<FrameConfig>) => elements(parse(build(html, "A title", over)), "script").map((el) => attrs(el)).filter((a) => a.src).map((a) => `${a.src.split("/").at(-1)}${"data-live" in a ? " live" : ""}`);
  const slide = '<section data-slide class="concept_diagram"><figure><script type="application/json" class="scene">{"draw":"light"}</script></figure></section>';
  it("comes with a scene, before the runtime, and only lets the student through the steps where the slide can be operated", () => {
    expect(files(slide, { interactive: true })).toEqual(["scene.js live", "scene-science.js", "scene-maths.js", "runtime.js"]);
    expect(files(slide, { interactive: false })).toEqual(["scene.js", "scene-science.js", "scene-maths.js", "runtime.js"]);
  });
  it("isn't loaded for anything else, nor for a teacher's slide", () => {
    expect(files('<section data-slide class="concept_diagram"><p class="scene">A scene from a play.</p><script>const scene = 1;</script></section>')).toEqual(["runtime.js"]);
    expect(files(slide, { source: "upload" })).toEqual(["runtime.js"]);
  });
});

describe("the kit", () => {
  const [css, games, scenes] = ["slide.css", "games.css", "scene.css"].map((file) => readFileSync(new URL(`../../public/slide-frame/${file}`, import.meta.url), "utf8"));
  it("has a skeleton for every template the router can name", () => {
    for (const name of [...TEMPLATES, ...GAME_TEMPLATES]) expect(SLIDE_TEMPLATES_MD).toContain(`### ${name}\n`);
  });
  it("styles every class it tells the model to use", () => {
    const used = new Set([...SLIDE_TEMPLATES_MD.matchAll(/<(?!script)\w[^>]*class="([^"]+)"/g)].flatMap((m) => m[1].split(" ")).filter((c) => c !== "TEMPLATE"));
    for (const c of used) expect(css + games + scenes + build(""), c).toMatch(new RegExp(`\\.${c}[^\\w-]`));
  });
  it("takes every colour from the deck", () => {
    expect(css.match(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/gi)).toBe(null);
  });
  it("stays near 5,500 tokens, because it's in every prompt: 2,000 for the slides, 1,500 for the scenes and 2,000 for the eight games", () => {
    expect(SLIDE_TEMPLATES_MD.length / 3.6).toBeLessThan(5600);
  });
  it("ships the installed version of KaTeX, with no font left to fetch", () => {
    const { version } = JSON.parse(readFileSync(new URL("../../node_modules/katex/package.json", import.meta.url), "utf8"));
    for (const file of ["katex.css", "katex.js"]) {
      const body = readFileSync(new URL(`../../public/slide-frame/${file}`, import.meta.url), "utf8");
      expect(body.slice(0, 40)).toContain(`KaTeX ${version}`);
      if (file.endsWith("css")) expect(body).not.toMatch(/url\((?!data:)/);
    }
  });
});
