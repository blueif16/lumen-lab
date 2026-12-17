import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { connection } from "next/server";
import games from "@/app/design/games/games.json";
import { Deck } from "@/components/deck/Deck";
import { PRESET_OUTPUT } from "@/lib/interactions";

export const metadata: Metadata = { title: "The companion, without a model" };

/**
 * The real deck against the pretend server of tests/deck/mock-api.js, so everything the companion can do plays at once and the
 * same way every time. A word in the question picks the sample: see SAMPLES there. ?pace=0.2 is five times as fast.
 * Slide 3.a is a game: ?game=game_match for another one.
 */
export default async function StreamPage({ searchParams }: PageProps<"/dev/stream">) {
  await connection();
  const { pace, game } = await searchParams;
  const sample = games.games.find((g) => g.template === (game ?? "game_sort"));
  const mock = await readFile(path.join(process.cwd(), "tests/deck/mock-api.js"), "utf8");
  const options = { teaching: true, reply: "stream", pace: Number(pace) || 1, output: PRESET_OUTPUT, game: sample && { title: sample.title, template: sample.template, html: sample.html } };
  // Before the page's own code, and from the start every time. Nothing here comes from the student.
  const setup = `for (const k of ["loop", "position"]) localStorage.removeItem("learnease:" + k + ":demo"); window.__mock = ${JSON.stringify(options).replaceAll("<", "\\u003c")};\n${mock}`;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: setup }} />
      {/* Over everything and never in the way of a click. These answers aren't the companion's own. */}
      <p className="pointer-events-none fixed left-1/2 top-0 z-50 -translate-x-1/2 rounded-b-md bg-ink px-3 py-0.5 text-xs text-card">Sample answers without a model</p>
      <Deck sessionId="demo" />
    </>
  );
}
