// What he thinks they know, course by course, and when each question comes back. They can put anything right here. In the look
// of the courses' pages (docs/design/courses.md), and calm: a list to read, with no score (docs/design/memory.md).
import type { Metadata } from "next";
import { connection } from "next/server";
import { front } from "@/components/front/font";
import { Lead } from "@/components/front/Lead";
import { SidePiles } from "@/components/front/SidePiles";
import { Top } from "@/components/front/Top";
import { Mascot } from "@/components/guide/Mascot";
import { PageSlide } from "@/components/site/PageSlide";
import { Shell } from "@/components/site/Shell";
import { currentUser } from "@/lib/account";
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
  const me = await currentUser(), items = (await recallOf(me?.id ?? null)).filter((r) => r.askings.length).map(toItem);
  return (
    <PageSlide><Shell at={null} corners={false} footer={false} className={`front ${front.variable}`}>
      <main className="c-page">
        <Top back={{ href: "/courses", word: copy.course.back, label: copy.course.back }} me={me} />
        {/* The words are his, so he's beside them. */}
        <Lead title={WORDS.title} fill="var(--color-answer)" beside={<Mascot face="attentive" side="right" size={168} />}>{items.length ? WORDS.lede : WORDS.empty}</Lead>
        <Known items={items} />
      </main>
      <SidePiles />
    </Shell></PageSlide>
  );
}
