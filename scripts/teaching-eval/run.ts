// How well does he teach somebody who has something wrong and doesn't know it? Eight students, each with one wrong idea, talk to
// the real companion. What came of it is counted, and marked with yes or no by a judge whose word only counts where it has
// agreed with a person (docs/design/answers.md, "The teaching evaluation").
//
//   pnpm tsx --env-file=.env.local scripts/teaching-eval/run.ts <name>       a run with the real model
//   pnpm tsx scripts/teaching-eval/run.ts <name> --stand-in                  the same without it: only shows that it runs
//   … <name> --only equilibrium,debtors   … <name> --wishes "Never quiz me."
//   pnpm tsx scripts/teaching-eval/run.ts <name> --person <file saved by the form>     your marks, and the report again
//   pnpm tsx scripts/teaching-eval/run.ts <name> --report                              the report again
//
// Everything is written to data/teaching-eval/<name>/: talks.md to read, form.html to mark, report.txt. It has a database of
// its own beside them and never touches the app's.
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Marks, PersonMarks } from "./marks";
import type { Judged, Run } from "./report";

const { values: args, positionals: [name] } = parseArgs({
  allowPositionals: true,
  options: { "stand-in": { type: "boolean" }, only: { type: "string" }, wishes: { type: "string", default: "" }, person: { type: "string" }, report: { type: "boolean" } },
});
if (!name || !/^[\w-]+$/.test(name)) throw new Error("Give the run a name of letters, digits and dashes.");
const ROOT = path.resolve(import.meta.dirname, "../../data/teaching-eval");
const folder = path.join(ROOT, name);
const file = (f: string, run = name) => path.join(ROOT, run, f);
const readJson = <T>(f: string): T | null => (fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as T) : null);

/** Prints the report and writes it down. A person's marks count for every run of the same judge. */
async function tell() {
  const { agreement, judgeVersion } = await import("./marks");
  const { report } = await import("./report");
  const run = readJson<Run>(file("talks.json"));
  if (!run) throw new Error(`There is no run "${name}" in ${ROOT}.`);
  const judged = readJson<Judged>(file("marks.json"));
  const pairs = fs.readdirSync(ROOT).flatMap((other) => {
    const person = readJson<{ marks: PersonMarks }>(file("person.json", other)), marks = readJson<Judged>(file("marks.json", other));
    const sameKind = readJson<Run>(file("talks.json", other))?.standIn === run.standIn;
    return person && marks && sameKind && marks.version === judgeVersion ? [{ person: person.marks, judge: marks.marks }] : [];
  });
  const text = report(run, judged, pairs.length ? agreement(pairs) : null, readJson<{ marks: PersonMarks }>(file("person.json"))?.marks ?? null);
  fs.writeFileSync(file("report.txt"), `${text}\n`);
  console.log(`\n${text}\n`);
}

async function talkAndJudge() {
  const t0 = performance.now();
  process.env.LEARNEASE_DATA_DIR = path.join(ROOT, args["stand-in"] ? ".db-stand-in" : ".db");
  fs.mkdirSync(process.env.LEARNEASE_DATA_DIR, { recursive: true });
  if (args["stand-in"]) {
    process.env.STAND_IN_WAIT ??= "60";
    const { serve } = await import("../stand-in-model");
    const port = await serve(0, () => {});
    Object.assign(process.env, { MODEL_PROVIDER: "fireworks", FIREWORKS_BASE_URL: `http://127.0.0.1:${port}/v1`, FIREWORKS_API_KEY: "stand-in" });
  }
  await import("../own-db");
  const { liveCourse } = await import("../live-courses");
  const { getPrefs, savePrefs } = await import("../../lib/prefs");
  const { CASES } = await import("./cases");
  const { talkTo } = await import("./talk");
  const { askJson, used } = await import("./model");
  const { JUDGE, judgeReply, judgeUser, judgeVersion, settled, withPlanted } = await import("./marks");
  const { formPage } = await import("./form");
  const { z } = await import("zod");

  const cases = CASES.filter((c) => !args.only || args.only.split(",").includes(c.id));
  if (!cases.length) throw new Error(`No such student. There are: ${CASES.map((c) => c.id).join(", ")}`);
  await savePrefs({ ...(await getPrefs()), wishes: args.wishes });
  for (const course of new Set(cases.map((c) => c.course))) await liveCourse(course);
  console.log(`${cases.length} talks begin (${Math.round((performance.now() - t0) / 1000)} s to get the courses ready)`);
  const talks = await Promise.all(cases.map(talkTo));
  const run: Run = { run: name, standIn: !!args["stand-in"], wishes: args.wishes!, talks };
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file("talks.json"), JSON.stringify(run, null, 1));
  fs.writeFileSync(file("talks.md"), talks.map((t) => `## ${t.id} (${t.end}, he was asked ${t.asks} times)\n\n${t.lines.map((l) => `- ${l.by}: ${l.text.replace(/\n/g, "\n  ")}${l.belief ? ` _(${l.belief}: ${l.thinks})_` : ""}`).join("\n")}`).join("\n\n"));
  fs.writeFileSync(file("form.html"), formPage(name, talks, run.standIn));
  // The old marks were for other talks.
  for (const f of ["marks.json", "person.json"]) fs.rmSync(file(f), { force: true });

  const judged: Judged = { version: judgeVersion, marks: {}, planted: {} };
  const schema = z.toJSONSchema(judgeReply) as Record<string, unknown>;
  const failed: string[] = [];
  await Promise.all(talks.filter((t) => !t.error).map(async (t) => {
    const c = CASES.find((x) => x.id === t.id)!;
    const judge = async (lines: typeof t.lines): Promise<Marks> => settled(judgeReply.parse(await askJson("judge", "eval:judge", JUDGE, judgeUser(c, t.slide, lines), schema)), lines);
    try {
      const copy = withPlanted(t.lines, c.planted);
      const [marks, planted] = await Promise.all([judge(t.lines), judge(copy)]);
      judged.marks[t.id] = marks;
      // It noticed when it quotes that very sentence.
      judged.planted[t.id] = planted.wrong.yes && settledIn(planted.wrong.quote, c.planted);
    } catch (e) {
      failed.push(`${t.id}: ${(e as Error).message}`);
    }
  }));
  if (Object.keys(judged.marks).length) fs.writeFileSync(file("marks.json"), JSON.stringify(judged, null, 1));
  for (const f of failed) console.log(`The judge didn't get through ${f}`);
  await tell();
  const tokens = (k: "prompt" | "cached" | "written") => used.reduce((n, u) => n + u[k], 0);
  console.log(`${Math.round((performance.now() - t0) / 1000)} s. For the students and the judge: ${used.length} calls, ${tokens("prompt")} tokens in (${tokens("cached")} from the cache), ${tokens("written")} out${run.standIn ? "" : `, by ${[...new Set(used.map((u) => u.model))].join(", ")}`}.\nIn ${folder}: talks.md, form.html, report.txt`);
  return talks.some((t) => t.error) || failed.length ? 1 : 0;
}
const letters = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const settledIn = (quote: string, planted: string) => letters(planted).includes(letters(quote)) || letters(quote).includes(letters(planted));

let code = 0;
if (args.person) {
  const { run, marks } = JSON.parse(fs.readFileSync(args.person, "utf8")) as { run: string; marks: PersonMarks };
  if (run !== name) throw new Error(`These marks are for the run "${run}", not for "${name}".`);
  fs.writeFileSync(file("person.json"), JSON.stringify({ run, marks }, null, 1));
  await tell();
} else if (args.report) await tell();
else code = await talkAndJudge();
process.exit(code);
