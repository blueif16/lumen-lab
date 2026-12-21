import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Deck } from "@/components/deck/Deck";
import { copy } from "@/lib/copy";

export const metadata: Metadata = { title: copy.landing.sampleTitle, robots: { index: false } };

/**
 * The real deck with recorded answers and no model, for the frame at the top of the landing page and for "Open the sample full
 * screen". It runs against the pretend server of tests/deck/mock-api.js, as /dev/stream does, so it plays the same way for
 * every visitor and costs nothing. The course is the heart course of a real tour run (public/showcase/heart/course.json, made by
 * scripts/showcase-course.ts): its slides, the lessons and the slide 3 order game the model made, and the answers it gave.
 */
export default async function Showcase({ searchParams }: PageProps<"/showcase">) {
  await connection();
  // Embedded on the front page, only the slide and its toolbar show: the course's name and the slide list are left out.
  // And there's one of him per screen: his layer here shows only while the front page's him is inside the demo, which the
  // front page says by setting data-him-in on this frame's <html> (components/front/FrontTop.tsx).
  const embed = (await searchParams).embed === "1";
  const mock = await readFile(path.join(process.cwd(), "tests/deck/mock-api.js"), "utf8");
  const options = { teaching: true, pace: 1, course: "/showcase/heart/course.json" };
  // Before the page's own code, and from the start on every visit. Nothing here comes from the visitor.
  const setup = `for (const k of ["loop", "position"]) localStorage.removeItem("learnease:" + k + ":demo"); window.__mock = ${JSON.stringify(options).replaceAll("<", "\\u003c")};\n${mock}`;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: setup }} />
      {embed && <style>{"[data-rail]{display:none} button[aria-keyshortcuts=F]{display:none} .guide{transition:opacity .25s ease} html:not([data-him-in]) .guide{opacity:0;visibility:hidden}"}</style>}
      <Deck sessionId="demo" />
    </>
  );
}
