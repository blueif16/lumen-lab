"use client";
// "Take the tour again", in the deck's settings. A plain link: /tour opens a fresh session of the sample course.
import Link from "next/link";
import { copy } from "@/lib/copy";

export function TourAgain() {
  return (
    <Link href="/tour" className="ml-auto mr-1 rounded-md px-2 py-1 text-sm font-medium text-ink underline decoration-companion decoration-2 underline-offset-4 hover:bg-soft">
      {copy.tour.again}
    </Link>
  );
}
