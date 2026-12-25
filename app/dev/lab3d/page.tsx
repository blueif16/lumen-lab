import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { connection } from "next/server";
import { readPartsFile } from "@/lib/assets/parts";
import { SHARED_ASSETS, SHARED_FOLDER } from "@/lib/assets/shared";
import { checkWidget } from "@/lib/widgets";
import { Gallery3d, type Shown3d } from "./Gallery3d";

export const metadata: Metadata = { title: "3D labs" };

const DIR = path.join(process.cwd(), "tests/lab3d");

interface ModelRun { topic: string; issues: string[] | null; widget: unknown }

/**
 * The 3D labs in tests/lab3d/fixtures, live, and the ones the model wrote in the last run of tests/lab3d/try-model.ts.
 * `?only=a,b` shows just those, side by side as on a board (for measuring two 3D labs at once), and `?w=420&h=560` gives each
 * box that size in pixels. `?model=eye` shows one of our models as the stage shows it when a lab says nothing but its name
 * and what flows in it; `?model=all` shows all of them. Nothing here calls a model.
 */
export default async function Lab3dPage({ searchParams }: PageProps<"/dev/lab3d">) {
  await connection(); // the files change while we work
  const { only, model, w, h } = await searchParams;
  const px = (n: unknown) => (typeof n === "string" && /^\d{2,4}$/.test(n) ? Number(n) : undefined);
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
  const ours = SHARED_ASSETS.filter((a) => a.kind === "model");
  const box = { width: px(w), height: px(h), models: ours.map(({ name, title }) => ({ name, title })) };
  if (typeof model === "string") {
    const asked = model === "all" ? ours : ours.filter((a) => model.split(",").includes(a.name));
    return <Gallery3d plain={await Promise.all(asked.map(plainLab))} fixtures={[]} written={[]} {...box} />;
  }
  const pick = (list: Shown3d[]) => (wanted ? list.filter((s) => wanted.has(s.name)) : list);
  return <Gallery3d plain={[]} fixtures={pick(fixtures)} written={pick(written)} {...box} />;
}

/** A model with nothing said about it but its name and, where its parts file says what goes along them, its paths. */
async function plainLab({ name, title }: { name: string; title: string }): Promise<Shown3d> {
  const text = await readFile(path.join(process.cwd(), SHARED_FOLDER, `${name}.parts.json`), "utf8").catch(() => null);
  const read = text === null ? null : readPartsFile(text);
  const flows = read?.ok ? Object.entries(read.parts.paths).filter(([, p]) => p.carries).map(([n]) => n).slice(0, 4) : [];
  return { name, topic: title, check: checkWidget({ kind: "lab", title, data: { stage: "3d", explore: { model: name, flows } } }) };
}
