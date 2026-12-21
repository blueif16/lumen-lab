import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { connection } from "next/server";
import { checkWidget } from "@/lib/widgets";
import { Gallery, type Shown } from "./Gallery";

export const metadata: Metadata = { title: "Widgets" };

const DIR = path.join(process.cwd(), "tests/widgets");

/** What tests/widgets/try-model.ts wrote last: widgets the model wrote from WIDGET_KIT_MD alone. */
interface ModelRun { topic: string; raw: string; issues: string[] | null; widget: unknown }

/**
 * Every fixture in tests/widgets/fixtures, live in its frame, and the widgets the model wrote in the last run of
 * tests/widgets/try-model.ts. Nothing here calls a model.
 */
export default async function WidgetsPage() {
  await connection(); // the files change while we work
  const names = (await readdir(path.join(DIR, "fixtures"))).filter((f) => f.endsWith(".json")).sort();
  const fixtures: Shown[] = await Promise.all(names.map(async (file) => {
    const check = checkWidget(JSON.parse(await readFile(path.join(DIR, "fixtures", file), "utf8")));
    return { name: file.replace(/\.json$/, ""), check };
  }));
  const runs: ModelRun[] = await readFile(path.join(DIR, "model-runs/latest.json"), "utf8").then((t) => JSON.parse(t), () => []);
  const written: Shown[] = runs.map((run, i) => ({
    name: `model-${i + 1}`,
    topic: run.topic,
    check: run.widget ? checkWidget(run.widget) : { ok: false, issues: run.issues ?? ["The answer wasn't JSON."] },
  }));
  return <Gallery fixtures={fixtures} written={written} />;
}
