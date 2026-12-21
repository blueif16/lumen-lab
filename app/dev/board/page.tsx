import type { Metadata } from "next";
import { BoardDemo } from "./BoardDemo";

export const metadata: Metadata = { title: "The board, scripted" };

/** The real board, driven by a scripted turn and a pretend voice, with every event it reports in a log. No model, no server.
 *  ?pace=4 plays four times as fast; ?play=1 starts the first turn on its own. */
export default async function BoardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { pace, play } = await searchParams;
  const p = Number(typeof pace === "string" ? pace : 1);
  return <BoardDemo pace={Number.isFinite(p) && p > 0 ? Math.min(p, 10) : 1} autoplay={play === "1"} />;
}
