"use client";
// The list itself. Every change is saved at once, and the page is read again afterwards, so it always shows what he has.
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { ForGood } from "@/components/front/ForGood";
import { useIsHere } from "@/components/site/Day";
import { WISHED, type Standing } from "@/lib/recall/schedule";
import type { RecallItem } from "@/lib/recall/types";
import { WORDS } from "./words";

const ORDER: Standing[] = ["shaky", "new", "solid", "known"];
const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric" });
/** After a long course a group has dozens. This many are in view, and the rest a press away. */
const IN_VIEW = 5;

export function Known({ items }: { items: RecallItem[] }) {
  // The course they were in last comes first.
  const courses = [...new Map([...items].sort((a, b) => b.lastAt - a.lastAt).map((i) => [i.courseId, i.course]))];
  return courses.map(([id, title]) => (
    <section key={id} data-course={id} aria-labelledby={`${id}-name`} className="mx-auto max-w-3xl">
      <h2 id={`${id}-name`} className="c-ours">{title}</h2>
      {ORDER.map((standing) => {
        const group = items.filter((i) => i.courseId === id && i.standing === standing);
        return group.length > 0 && (
          <div key={standing} data-standing={standing} className="c-sheet">
            <h3>{WORDS.group[standing].title}</h3>
            <p>{WORDS.group[standing].about}</p>
            <ul>{group.slice(0, IN_VIEW).map((item) => <Item key={item.id} item={item} />)}</ul>
            {group.length > IN_VIEW && (
              <details data-more>
                <summary>{WORDS.more(group.length - IN_VIEW)}</summary>
                <ul>{group.slice(IN_VIEW).map((item) => <Item key={item.id} item={item} />)}</ul>
              </details>
            )}
          </div>
        );
      })}
    </section>
  ));
}

/** When it comes back. "" until the page knows the day. */
function whenOf({ dueAt, onSlide, slide }: RecallItem, isHere: boolean): string | null {
  if (dueAt === null) return null;
  if (onSlide && slide) return WORDS.comesThere(slide.order);
  if (dueAt === WISHED) return WORDS.comesNext;
  return !isHere ? "" : isPast(dueAt) ? WORDS.comesSoon : WORDS.comesBack(day(dueAt));
}

function Item({ item }: { item: RecallItem }) {
  const router = useRouter(), question = useId();
  const [isSaving, save] = useTransition();
  const [hasFailed, setFailed] = useState(false);
  const address = `/api/recall/${encodeURIComponent(item.id)}`;
  const say = (what: "known" | "again") => save(async () => {
    const res = await fetch(address, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ say: what }) }).catch(() => null);
    // One that is gone already isn't on the new list either.
    setFailed(!res || (!res.ok && res.status !== 404));
    router.refresh();
  });
  const when = whenOf(item, useIsHere());
  return (
    <li data-item={item.id}>
      <p id={question} className="whitespace-pre-line text-[1.15rem] leading-snug">{item.question}</p>
      {item.slide && <p className="mt-1 text-navy-soft">{WORDS.slide(item.slide.order, item.slide.title)}</p>}
      {item.picked && item.standing === "shaky" && <p className="mt-1 text-navy-soft">{WORDS.picked(item.picked)}</p>}
      {/* Closed at first: reading the answer now would spoil the question later. */}
      <details className="mt-1"><summary className="w-fit cursor-pointer text-navy-soft">{WORDS.show}</summary><p className="mt-1">{item.answer}</p></details>
      <div className="c-acts mt-2 flex flex-wrap items-baseline justify-end gap-x-5 gap-y-1">
        {when !== null && <span data-when className="mr-auto text-navy-soft">{when || "\u00a0"}</span>}
        {item.standing !== "known" && <button type="button" aria-describedby={question} disabled={isSaving} onClick={() => say("known")}>{WORDS.know}</button>}
        {item.dueAt !== WISHED && <button type="button" aria-describedby={question} disabled={isSaving} onClick={() => say("again")}>{WORDS.again}</button>}
        <ForGood url={address} about={question} press={WORDS.remove} onGone={() => router.refresh()} />
      </div>
      {hasFailed && <p role="alert" className="mt-1">{WORDS.failed}</p>}
    </li>
  );
}

const isPast = (ms: number) => ms <= Date.now();
