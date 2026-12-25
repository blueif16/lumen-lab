import type { Metadata } from "next";
import { BoardDemo } from "./BoardDemo";

export const metadata: Metadata = { title: "The board, scripted" };

/** The real board, driven by a scripted turn and a pretend voice, with every event it reports in a log. No model, no server.
 *  ?pace=4 plays four times as fast; ?play=1 starts the first turn on its own; ?case=fit puts a quiz and cards in a 6×6 and a
 *  12×8 box instead; ?case=kinds one thing of each kind; ?case=heart the heart's board with the 3D heart lab on it;
 *  ?case=draw drawing by hand: sketches, marks and rubbing out. */
export default async function BoardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { pace, play, case: scene } = await searchParams;
  const p = Number(typeof pace === "string" ? pace : 1);
  return <BoardDemo pace={Number.isFinite(p) && p > 0 ? Math.min(p, 10) : 1} autoplay={play === "1"} scene={scene === "fit" || scene === "kinds" || scene === "heart" || scene === "draw" ? scene : "turns"} />;
}
