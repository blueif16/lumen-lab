import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { connection } from "next/server";
import { checkWidget } from "@/lib/widgets";
import { Gallery3d, type Shown3d } from "./Gallery3d";

export const metadata: Metadata = { title: "3D labs" };

const DIR = path.join(process.cwd(), "tests/lab3d");

interface ModelRun { topic: string; issues: string[] | null; widget: unknown }

/**
 * The 3D labs in tests/lab3d/fixtures, live, and the ones the model wrote in the last run of tests/lab3d/try-model.ts.
 * `?only=a,b` shows just those, side by side as on a board (for measuring two 3D labs at once). Nothing here calls a model.
 */
export default async function Lab3dPage({ searchParams }: PageProps<"/dev/lab3d">) {
  await connection(); // the files change while we work
  const only = (await searchParams).only;
  const wanted = typeof only === "string" ? new Set(only.split(",")) : null;
  const names = (await readdir(path.join(DIR, "fixtures"))).filter((f) => f.endsWith(".json")).sort();
  const fixtures: Shown3d[] = await Promise.all(names.map(async (file) => ({
    name: file.replace(/\.json$/, ""),
    check: checkWidget(JSON.parse(await readFile(path.join(DIR, "fixtures", file), "utf8"))),
  })));
  const runs: ModelRun[] = await readFile(path.join(DIR, "model-runs/latest.json"), "utf8").then((t) => JSON.parse(t), () => []);
  const written: Shown3d[] = runs.map((run, i) => ({
    name: `model-${i + 1}`,
    topic: run.topic,
    check: run.widget ? checkWidget(run.widget) : { ok: false, issues: run.issues ?? ["The answer wasn't JSON."] },
  }));
  const pick = (list: Shown3d[]) => (wanted ? list.filter((s) => wanted.has(s.name)) : list);
  return <Gallery3d fixtures={pick(fixtures)} written={pick(written)} />;
}
