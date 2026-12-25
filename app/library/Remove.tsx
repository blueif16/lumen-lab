"use client";
// Deletes a saved thing, in the list or on its own page. On a board it stays.
import { useRouter } from "next/navigation";
import { startTransition } from "react";
import { ForGood } from "@/components/front/ForGood";
import { BACK } from "@/components/site/PageSlide";

/** `alone`: from its own page, which then leads back to the list. */
export function Remove({ id, about, alone = false }: { id: string; about: string; alone?: boolean }) {
  const router = useRouter();
  const gone = () => startTransition(() => { if (alone) router.replace("/library", { transitionTypes: BACK }); router.refresh(); });
  return <ForGood url={`/api/library/${encodeURIComponent(id)}`} about={about} onGone={gone} />;
}
