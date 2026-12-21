// Every script the widget frame loads must parse. No other unit test loads runtime.js or a kind's script whole, so a
// merge that declared a name twice (Dec 20: `parts`, once for fitting and once for step 2's parts) passed every test
// and broke every widget in the browser.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Script } from "node:vm";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "public/widget-frame");
const scripts = readdirSync(DIR).filter((f) => f.endsWith(".js"));

describe("the widget frame's scripts", () => {
  it("are there", () => expect(scripts).toEqual(expect.arrayContaining(["runtime.js", "pure.js", "lab.js", "quiz.js", "cards.js"])));
  it.each(scripts)("%s parses", (f) => {
    expect(() => new Script(readFileSync(join(DIR, f), "utf8"), { filename: f })).not.toThrow();
  });
});
