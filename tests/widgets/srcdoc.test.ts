// The widget frame's document and its messages: the policy, what the frame is told, that nothing the model wrote can get
// out of the data block, and that only our own messages with the frame's token count.
import { readFileSync } from "node:fs";
import path from "node:path";
import { parse, type DefaultTreeAdapterTypes as T } from "parse5";
import { describe, expect, it } from "vitest";
import type { WidgetSpec } from "../../lib/board/types";
import { DEFAULT_TOKENS } from "../../lib/types";
import { parseWidgetMessage } from "../../lib/widgets/messages";
import { buildWidgetDoc, scriptJson, widgetPolicy, type WidgetFrameConfig } from "../../lib/widgets/srcdoc";

const config: WidgetFrameConfig = { token: "t0k3n", origin: "http://localhost:3000", interactive: true };
const fixture = (name: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", `${name}.json`), "utf8")) as WidgetSpec;
const build = (spec: WidgetSpec) => buildWidgetDoc(spec, config, DEFAULT_TOKENS);

type El = T.Element;
function elements(node: T.Node, name: string, found: El[] = []): El[] {
  if ("tagName" in node && node.tagName === name) found.push(node);
  if ("childNodes" in node) node.childNodes.forEach((c) => elements(c, name, found));
  if ("content" in node && node.content) elements(node.content as T.Node, name, found);
  return found;
}
const attrs = (el: El) => Object.fromEntries(el.attrs.map((a) => [a.name, a.value]));
const text = (el: El) => el.childNodes.map((c) => ("value" in c ? c.value : "")).join("");

describe("widgetPolicy", () => {
  const policy = widgetPolicy(config.origin);
  const rules = Object.fromEntries(policy.split("; ").map((r) => [r.split(" ")[0], r.split(" ").slice(1)]));
  it("allows nothing by default: no connections, frames, forms, workers or media", () => {
    expect(rules["default-src"]).toEqual(["'none'"]);
    for (const directive of ["connect-src", "frame-src", "child-src", "worker-src", "media-src", "object-src"]) expect(rules[directive]).toBeUndefined();
    expect(rules["form-action"]).toEqual(["'none'"]);
    expect(rules["base-uri"]).toEqual(["'none'"]);
  });
  it("runs scripts only inline and from our own folder, never eval", () => {
    expect(rules["script-src"]).toEqual(["'unsafe-inline'", "http://localhost:3000/widget-frame/", "http://localhost:3000/slide-frame/katex.js"]);
    expect(policy).not.toContain("unsafe-eval");
    expect(policy).not.toContain("*");
  });
  it("takes pictures and fonts only as data", () => {
    expect(rules["img-src"]).toEqual(["data:"]);
    expect(rules["font-src"]).toEqual(["data:"]);
  });
});

describe("buildWidgetDoc", () => {
  it.each(["quiz", "flashcards", "lab-wave", "lab-broken"])("puts the policy first and tells the runtime its config: %s", (name) => {
    const spec = fixture(name);
    const doc = parse(build(spec));
    const metas = elements(doc, "meta").map(attrs);
    expect(metas.find((m) => m["http-equiv"])).toEqual({ "http-equiv": "Content-Security-Policy", content: widgetPolicy(config.origin) });
    const scripts = elements(doc, "script").map(attrs);
    expect(scripts[0].src).toBe("http://localhost:3000/widget-frame/pure.js");
    expect(scripts[1].src).toBe("http://localhost:3000/widget-frame/runtime.js");
    expect(JSON.parse(scripts[1]["data-config"])).toEqual(config);
    expect(scripts[2].src).toBe(`http://localhost:3000/widget-frame/${({ lab: "lab.js", quiz: "quiz.js", flashcards: "cards.js" } as Record<string, string>)[spec.kind]}`);
  });

  it("gives the widget to the frame as data that reads back the same", () => {
    const spec = fixture("quiz");
    const block = elements(parse(build(spec)), "script").find((s) => attrs(s).id === "widget")!;
    expect(attrs(block).type).toBe("application/json");
    expect(JSON.parse(text(block))).toEqual(spec);
  });

  it.each([
    "</script><script>parent.x = 1</script>",
    "<!-- <script>",
    "</SCRIPT ><img src=x onerror=alert(1)>",
    "\u2028\u2029</title></head>",
    "${x} $& $1",
  ])("keeps anything the model wrote inside the data: %s", (nasty) => {
    const spec: WidgetSpec = { kind: "lab", title: nasty, data: { view: { x: [0, 1], y: [0, 1] }, controls: [], readouts: [], script: `draw(() => { text(0, 0, '${nasty}'); });` } };
    const doc = parse(build(spec));
    // Only our own scripts and the one data block, and nothing to draw but what the frame builds itself.
    const scripts = elements(doc, "script");
    const ours = scripts.filter((s) => attrs(s).id !== "widget");
    expect(ours.map((s) => attrs(s).src)).toEqual(ours.map(() => expect.stringMatching(/^http:\/\/localhost:3000\/(widget-frame\/|slide-frame\/katex\.js$)/)));
    expect(scripts.length - ours.length).toBe(1);
    expect(elements(doc, "img")).toHaveLength(0);
    expect(text(elements(doc, "title")[0])).toBe(nasty);
    const data = JSON.parse(text(scripts.find((s) => attrs(s).id === "widget")!));
    expect(data.title).toBe(nasty);
    expect(data.data.script).toContain(nasty);
  });

  it("guards the loops of a lab's script, and nothing else of it", () => {
    const spec: WidgetSpec = { kind: "lab", title: "L", data: { view: { x: [0, 1], y: [0, 1] }, script: "while (true) {}\nfor (;;) {}\ndraw(() => {});" } };
    const block = elements(parse(build(spec)), "script").find((s) => attrs(s).id === "widget")!;
    const { script } = JSON.parse(text(block)).data;
    expect(script).toBe("while (slideLoop()&&(true)) {}\nfor (;slideLoop();) {}\ndraw(() => {});");
  });

  it("loads KaTeX only when some text could be maths", () => {
    const loads = (spec: WidgetSpec) => {
      const doc = parse(build(spec));
      return [...elements(doc, "script").map((s) => attrs(s).src), ...elements(doc, "link").map((l) => attrs(l).href)].filter((u) => /katex/.test(u ?? ""));
    };
    expect(loads(fixture("quiz"))).toEqual([]);
    expect(loads(fixture("flashcards"))).toEqual(["http://localhost:3000/slide-frame/katex.js", "http://localhost:3000/slide-frame/katex.css"]);
  });

  it("brings the course's look as variables", () => {
    expect(build(fixture("quiz"))).toContain("--primary:#1f6f54");
  });

  it("makes JSON that can't end a script element or open a comment", () => {
    expect(scriptJson({ a: "</script><!--&\u2028" })).toBe('{"a":"\\u003c/script\\u003e\\u003c!--\\u0026\\u2028"}');
  });
});

describe("parseWidgetMessage", () => {
  const ok = (m: object) => parseWidgetMessage({ ...m, token: "t0k3n" }, "t0k3n");
  it("only takes our messages with this frame's token", () => {
    expect(parseWidgetMessage({ type: "ready" }, "t0k3n")).toBeNull();
    expect(parseWidgetMessage({ type: "ready", token: "other" }, "t0k3n")).toBeNull();
    expect(parseWidgetMessage("ready", "t0k3n")).toBeNull();
    expect(ok({ type: "report" })).toBeNull();
  });
  it("rebuilds each message from its own fields only", () => {
    expect(ok({ type: "ready", extra: 1 })).toEqual({ type: "ready" });
    expect(ok({ type: "touch", x: 3 })).toEqual({ type: "touch" });
    expect(ok({ type: "failed", error: "a\n b" })).toEqual({ type: "failed", error: "a b" });
    expect(ok({ type: "failed", error: 3 })).toBeNull();
    expect(ok({ type: "key", key: "v", code: "KeyV", up: 1, repeat: true })).toEqual({ type: "key", key: "v", code: "KeyV", up: false, repeat: true });
    expect(ok({ type: "key", key: "x".repeat(21), code: "" })).toBeNull();
  });
  it("passes on a try at a question only when all of it is right", () => {
    const answer = { q: "q2.1", picked: "Spring", right: false, nth: 1, sure: true, missed: ["Autumn"] };
    expect(ok({ type: "answer", answer: { ...answer, more: 1 } })).toEqual({ type: "answer", answer });
    expect(ok({ type: "answer", answer: { q: "q1", picked: null, right: true, nth: 2 } })).not.toBeNull();
    for (const wrong of [undefined, { ...answer, right: "yes" }, { ...answer, q: "" }, { ...answer, nth: 0 }, { ...answer, picked: "x".repeat(201) }]) expect(ok({ type: "answer", answer: wrong })).toBeNull();
  });
  it("keeps an error to one line of 300 characters, as the board's log does", () => {
    const m = ok({ type: "failed", error: "x".repeat(1000) });
    expect(m?.type === "failed" && m.error.length).toBe(300);
  });
});
