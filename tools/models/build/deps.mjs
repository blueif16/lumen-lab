// The packages the builders use. They're only needed to make a model, so they aren't the app's: they live in a folder of
// their own (LAB_TOOLS, or ~/.cache/learnease-models), installed as README.md says.
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const folder = process.env.LAB_TOOLS ?? path.join(os.homedir(), ".cache/learnease-models");
export async function dep(name) {
  const home = path.join(folder, "node_modules", name);
  if (!existsSync(home)) throw new Error(`"${name}" isn't in ${folder}. Install the builders' packages first: tools/models/build/README.md`);
  const { exports: e, module, main } = JSON.parse(readFileSync(path.join(home, "package.json"), "utf8"));
  const pick = (x) => (typeof x === "string" || !x ? x : pick(x.import ?? x.node ?? x.default));
  return import(pathToFileURL(path.join(home, pick(e?.["."] ?? e) ?? module ?? main ?? "index.js")).href);
}
