// Their library: everything they saved from their boards, newest first, each opening alone at /library/<id>. In the look of the
// courses' pages (docs/design/courses.md), its things as sheets, like the slides of a course: what he wrote or drew as it was,
// a picture by itself, and any other widget by a piece of what is in it.
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { front } from "@/components/front/font";
import { Lead } from "@/components/front/Lead";
import { SidePiles } from "@/components/front/SidePiles";
import { Top } from "@/components/front/Top";
import { Day } from "@/components/site/Day";
import { FORWARD, PageSlide } from "@/components/site/PageSlide";
import { Shell } from "@/components/site/Shell";
import { currentUser } from "@/lib/account";
import { copy } from "@/lib/copy";
import { isMade } from "@/lib/images/schema";
import { timedPage } from "@/lib/timing";
import { glanceOf } from "@/lib/widgets/glance";
import { listSavedThings } from "@/lib/widgets/library";
import type { SavedThing } from "@/lib/widgets/saved";
import { Preview, WidgetGlance } from "./Preview";
import { Remove } from "./Remove";
import { WORDS } from "./words";

export const metadata: Metadata = { title: `${WORDS.title} · ${copy.app.name}` };

function Shown({ thing }: { thing: SavedThing }) {
  if (thing.type !== "widget") return <Preview thing={thing} />;
  const { widget } = thing, picture = widget.kind === "image" && isMade(widget.data) ? widget.data : null;
  if (!picture) return <WidgetGlance glance={glanceOf(widget)} />;
  // A generated picture from our own route; a web picture from its own address, as on the board.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={picture.source === "generated" ? `/api/images/${picture.asset}` : picture.url} alt={picture.alt} loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />;
}

export default async function Library() {
  await connection(); // a person's own library, read on every visit
  await timedPage("/library"); // where its time goes, in the log (lib/timing.ts)
  const me = await currentUser(), saved = await listSavedThings(me?.id ?? null);
  return (
    <PageSlide><Shell at={null} corners={false} footer={false} className={`front ${front.variable}`}>
      <main className="c-page">
        <Top back={{ href: "/courses", word: copy.course.back, label: copy.course.back }} me={me} />
        <Lead title={WORDS.title} fill="var(--color-you)">{saved.length ? WORDS.lede : WORDS.empty}</Lead>
        <ul className="c-saved" data-library>
          {saved.map((s) => {
            // What he wrote or drew says itself what it is, so only its kind stands under it.
            const kind = WORDS.kind[s.kind], name = s.thing.type === "widget" ? s.title : null;
            return (
              <li key={s.id} data-saved={s.id} data-kind={s.kind}>
                {/* The way lies over the sheet, not around it: what he wrote can have links in it, and a link can't stand in a link. */}
                <div className="c-saved-sheet">
                  <Link href={`/library/${s.id}`} transitionTypes={FORWARD} aria-label={[kind, s.title].filter(Boolean).join(": ")} />
                  <div className="l-sheet" inert><Shown thing={s.thing} /></div>
                </div>
                <p id={`${s.id}-name`} className="c-saved-name">{name ?? kind}</p>
                <div className="c-saved-foot"><span>{name && `${kind} · `}<Day at={s.createdAt} /></span><Remove id={s.id} about={`${s.id}-name`} /></div>
              </li>
            );
          })}
        </ul>
      </main>
      <SidePiles />
    </Shell></PageSlide>
  );
}
