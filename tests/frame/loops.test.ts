import { describe, expect, it } from "vitest";
import { guardLoops, guardScripts } from "../../lib/slide-kit/loops";

/** Runs a guarded script. The guard gives up after `limit` turns instead of after some time. */
function run(js: string, limit = 1000): unknown {
  let turns = 0;
  const slideLoop = () => {
    if (++turns > limit) throw new Error("stopped");
    return true;
  };
  return new Function("slideLoop", `${guardLoops(js)}\n;return typeof r === "undefined" ? undefined : r`)(slideLoop);
}

describe("guardLoops", () => {
  it.each([
    "while(true){}", "while (1) ;", "for(;;){}", "for (let i = 0; ; i++) {}", "for(let i=0;i<10;i--){}", "do {} while (true)", "do { var x = 1 } while (x /* always */)",
    "outer: while (true) { for (;;) { continue outer } }", "let i = 0\nwhile (i < 5)\n  i + 1", "(() => { while (true) {} })()", "const s = `${(() => { while (true) {} })()}`",
    "for (let a = [1, 2].map((x) => { while (true) {} }); ;) {}", "for(/* ; */;/* ; */;/* ; */){}",
  ])("stops %s", (js) => expect(() => run(js)).toThrow("stopped"));

  it.each<[string, unknown]>([
    ["let r = 0; for (let i = 0; i < 5; i++) r += i", 10],
    ["let r = 0, i = 0; while (i < 5, i < 3) { r += i; i++ }", 3],
    ["let r = 0; do { r++ } while (r < 4)", 4],
    ["let r = 0; for (const x of [1, 2, 3]) r += x", 6],
    ["let r = ''; for (const k in { a: 1, b: 2 }) r += k", "ab"],
    ["const r = 'while (true) { for (;;) {} }'", "while (true) { for (;;) {} }"],
    ['const r = "it\\"s while(" + \'for(;;)\'', 'it"s while(for(;;)'],
    ["const n = 2; const r = `while (${n > 1 ? `for(;;) ${n}` : '}'}) $ { \\` `", "while (for(;;) 2) $ { ` "],
    ["// while (true) {\nconst r = 1 /* for(;;) { */", 1],
    ["const r = 'a/b)'.split(/[/)]/).length", 3],
    ["const a = 8, b = 2, g = 2; const r = a / b / g", 2],
    ["const r = [1].map(() => { return /while\\(/.test('while(') })[0]", true],
    ["const o = { for: 1, while: 2 }; const r = o.for + o.while", 3],
    ["let r = 0; for (let i = 0, f = (a) => { return a; }; i < 3; i++) { r = f(i) }", 2],
    ["let r = 0; for (let i = 0; i < (() => { let n = 0; for (let j = 0; j < 4; j++) n++; return n })(); i++) r++", 4],
    ["let r = 0; label: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { if (j) continue label; r++ } }", 3],
    ["const größe = 3; let r = 0; while (r < größe) r++", 3],
    ["let r = 0; for (let i = 0; i < 3; ) { i++; r = i }", 3],
  ])("leaves the meaning alone: %s", (js, result) => {
    expect(run(js)).toEqual(result);
    expect(new Function(`${js}\n;return r`)()).toEqual(result); // the case itself is right
  });

  it("leaves a script it can't follow as it was", () => {
    for (const js of ["while (", "for (;;) }", "while (true) { 'open", "for(;;) { `${"]) expect(guardLoops(js)).toBe(js);
  });
  it("only touches scripts, and only those that run", () => {
    const html = '<p>while (true) {}</p><script type="application/json">{"a":"while(1)"}</script><script>while(x){}</script><script type="module">for(;;){}</script>';
    expect(guardScripts(html)).toBe('<p>while (true) {}</p><script type="application/json">{"a":"while(1)"}</script><script>while(slideLoop()&&(x)){}</script><script type="module">for(;slideLoop();){}</script>');
  });
});
