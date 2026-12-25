"use client";
// The line above a page when today's room is nearly or quite used. RoomNote.tsx has it from the server; RoomLine is for a page
// that is made once for everybody (the front page), which asks after it has opened.
import { useEffect, useState } from "react";
import type { RoomWords } from "@/app/api/room/route";

export const RoomStrip = ({ words }: { words: string }) => (
  <p role="status" className="bg-navy px-5 py-3.5 text-center text-[16px] leading-relaxed text-balance text-paper">{words}</p>
);

export function RoomLine() {
  const [words, setWords] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    // Without an answer the page is as it is on any other day.
    fetch("/api/room", { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<RoomWords>) : null)).then((room) => { if (!gone) setWords(room?.words ?? null); }, () => {});
    return () => { gone = true; };
  }, []);
  return words && <RoomStrip words={words} />;
}
