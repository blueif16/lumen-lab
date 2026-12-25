// The app is called Lumen Lab wherever somebody reads it, and in what he is told, since he may say it. The older name stays
// where nobody reads it: storage keys, cookies, folders and comments.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(import.meta.dirname, "../..");
const files = ["app", "components", "lib/prompts"].flatMap((dir) => readdirSync(path.join(ROOT, dir), { recursive: true, encoding: "utf8" }).map((f) => `${dir}/${f}`))
  .filter((f) => /\.(tsx?|md)$/.test(f)).concat("lib/copy.ts", "lib/passages/look.ts");

describe("the name of the app", () => {
  it("is Lumen Lab in every word on a page and in every prompt", () => {
    const old = files.filter((f) => /LearnE(?:as|AS)E?/.test(readFileSync(path.join(ROOT, f), "utf8").replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "")));
    expect(files.length).toBeGreaterThan(200);
    expect(old).toEqual([]);
  });
});
