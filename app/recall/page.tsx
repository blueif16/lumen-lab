// What he thinks they know, course by course, and when each question comes back. They can put anything right here. An outside
// page like the others (docs/UI.md), and calm: a list to read, with no score (docs/design/memory.md).
import type { Metadata } from "next";
import { connection } from "next/server";
import { Shell } from "@/components/site/Shell";
import { viewerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { recallOf } from "@/lib/recall/store";
import { toItem } from "@/lib/recall/stream";
import { timedPage } from "@/lib/timing";
import { Known } from "./Known";
import { WORDS } from "./words";

export const metadata: Metadata = { title: `${WORDS.title} · ${copy.app.name}` };

export default async function Recall() {
  await connection(); // their own list, read on every visit
  await timedPage("/recall"); // where its time goes, in the log (lib/timing.ts)
  const items = (await recallOf(await viewerId())).filter((r) => r.askings.length).map(toItem);
  return (
    <Shell at={null}>
      <main className="paper-ground grain relative">
        <div className="mx-auto max-w-3xl px-5 pt-32 pb-24 sm:px-10 sm:pt-40">
          <h1 className="font-display text-[clamp(2.75rem,6vw,4.5rem)] leading-[1] font-normal tracking-[-0.015em]">{WORDS.title}</h1>
          <p className="mt-5 max-w-xl font-display text-[21px] leading-snug text-navy/75">{items.length ? WORDS.lede : WORDS.empty}</p>
          <Known items={items} />
        </div>
      </main>
    </Shell>
  );
}
