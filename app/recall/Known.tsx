"use client";
// The list itself. Every change is saved at once, and the page is read again afterwards, so it always shows what he has.
import { useRouter } from "next/navigation";
import { useId, useState, useSyncExternalStore, useTransition } from "react";
import { WISHED, type Standing } from "@/lib/recall/schedule";
import type { RecallItem } from "@/lib/recall/types";
import { WORDS } from "./words";

const ORDER: Standing[] = ["shaky", "new", "solid", "known"];
const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric" });
/** After a long course a group has dozens. This many are in view, and the rest a press away. */
const IN_VIEW = 5;
/** The server's clock and theirs can be a day apart, so a day is only written once the page is in their browser. */
const never = () => () => {};
const useIsHere = () => useSyncExternalStore(never, () => true, () => false);

export function Known({ items }: { items: RecallItem[] }) {
  // The course they were in last comes first.
  const courses = [...new Map([...items].sort((a, b) => b.lastAt - a.lastAt).map((i) => [i.courseId, i.course]))];
  return courses.map(([id, title]) => (
    <section key={id} data-course={id} className="mt-16">
      <h2 className="font-display text-[30px] leading-tight">{title}</h2>
      {ORDER.map((standing) => {
        const group = items.filter((i) => i.courseId === id && i.standing === standing);
        return group.length > 0 && (
          <div key={standing} data-standing={standing} className="mt-8">
            <h3 className="text-[17px] font-semibold">{WORDS.group[standing].title}</h3>
            <p className="mt-0.5 text-[15px] text-navy-soft">{WORDS.group[standing].about}</p>
            <ul className="mt-3">{group.slice(0, IN_VIEW).map((item) => <Item key={item.id} item={item} />)}</ul>
            {group.length > IN_VIEW && (
              <details data-more>
                <summary className="cursor-pointer border-t border-navy/12 py-3 text-[15px] text-navy-soft">{WORDS.more(group.length - IN_VIEW)}</summary>
                <ul>{group.slice(IN_VIEW).map((item) => <Item key={item.id} item={item} />)}</ul>
              </details>
            )}
          </div>
        );
      })}
    </section>
  ));
}

const button = "cursor-pointer rounded-md py-1 text-[15px] underline decoration-navy/25 underline-offset-4 hover:decoration-navy disabled:opacity-50";

/** When it comes back. "" until the page knows the day. */
function whenOf({ dueAt, onSlide, slide }: RecallItem, isHere: boolean): string | null {
  if (dueAt === null) return null;
  if (onSlide && slide) return WORDS.comesThere(slide.order);
  if (dueAt === WISHED) return WORDS.comesNext;
  return !isHere ? "" : isPast(dueAt) ? WORDS.comesSoon : WORDS.comesBack(day(dueAt));
}

function Item({ item }: { item: RecallItem }) {
  const router = useRouter(), question = useId();
  const [isSure, setSure] = useState(false);
  const [isSaving, save] = useTransition();
  const [hasFailed, setFailed] = useState(false);
  const change = (init: RequestInit) => save(async () => {
    const res = await fetch(`/api/recall/${encodeURIComponent(item.id)}`, init).catch(() => null);
    // One that is gone already isn't on the new list either.
    setFailed(!res || (!res.ok && res.status !== 404));
    router.refresh();
  });
  const say = (what: "known" | "again") => change({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ say: what }) });
  const when = whenOf(item, useIsHere());
  return (
    <li data-item={item.id} className="border-t border-navy/12 py-5">
      <p id={question} className="whitespace-pre-line text-[18px] leading-snug">{item.question}</p>
      {item.slide && <p className="mt-1 text-[15px] text-navy-soft">{WORDS.slide(item.slide.order, item.slide.title)}</p>}
      {item.picked && item.standing === "shaky" && <p className="mt-1 text-[15px] text-navy-soft">{WORDS.picked(item.picked)}</p>}
      {/* Closed at first: reading the answer now would spoil the question later. */}
      <details className="mt-1 text-[15px]"><summary className="w-fit cursor-pointer text-navy-soft">{WORDS.show}</summary><p className="mt-1">{item.answer}</p></details>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1">
        {when !== null && <span data-when className="mr-auto text-[15px] text-navy-soft">{when || "\u00a0"}</span>}
        {item.standing !== "known" && <button type="button" aria-describedby={question} disabled={isSaving} onClick={() => say("known")} className={button}>{WORDS.know}</button>}
        {item.dueAt !== WISHED && <button type="button" aria-describedby={question} disabled={isSaving} onClick={() => say("again")} className={button}>{WORDS.again}</button>}
        {/* It can't be brought back, so one press isn't enough. */}
        <button type="button" aria-describedby={question} disabled={isSaving} onBlur={() => setSure(false)} onClick={() => (isSure ? change({ method: "DELETE" }) : setSure(true))} className={button}>{isSure ? WORDS.removeForGood : WORDS.remove}</button>
      </div>
      {hasFailed && <p role="alert" className="mt-1 text-[15px]">{WORDS.failed}</p>}
    </li>
  );
}

const isPast = (ms: number) => ms <= Date.now();
