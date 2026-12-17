import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Deck } from "@/components/deck/Deck";
import { PRESET_OUTPUT } from "@/lib/interactions";

export const metadata: Metadata = { title: "The companion, without a model" };

/**
 * The real deck against the pretend server of tests/deck/mock-api.js, so everything the companion can do plays at once and the
 * same way every time. A word in the question picks the sample: see SAMPLES there. ?pace=0.2 is five times as fast.
 */
export default async function StreamPage({ searchParams }: PageProps<"/dev/stream">) {
  await connection();
  const { pace } = await searchParams;
  const mock = await readFile(path.join(process.cwd(), "tests/deck/mock-api.js"), "utf8");
  const options = { teaching: true, reply: "stream", pace: Number(pace) || 1, output: PRESET_OUTPUT };
  // Before the page's own code, and from the start every time. Nothing here comes from the student.
  const setup = `for (const k of ["loop", "position"]) localStorage.removeItem("learnease:" + k + ":demo"); window.__mock = ${JSON.stringify(options)};\n${mock}`;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: setup }} />
      <Deck sessionId="demo" />
    </>
  );
}
