"use client";
// The list itself. Every change is saved at once, and the page is read again afterwards, so it always shows what he has.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Standing } from "@/lib/recall/schedule";
import type { RecallItem } from "@/lib/recall/types";
import { WORDS } from "./words";

const ORDER: Standing[] = ["shaky", "new", "solid", "known"];
const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric" });

export function Known({ items }: { items: RecallItem[] }) {
  const courses = [...new Map(items.map((i) => [i.courseId, i.course]))];
  return courses.map(([id, title]) => (
    <section key={id} data-course={id} className="mt-16">
      <h2 className="font-display text-[30px] leading-tight">{title}</h2>
      {ORDER.map((standing) => {
        const group = items.filter((i) => i.courseId === id && i.standing === standing);
        return group.length > 0 && (
          <div key={standing} data-standing={standing} className="mt-8">
            <h3 className="text-[17px] font-semibold">{WORDS.group[standing].title}</h3>
            <p className="mt-0.5 text-[15px] text-navy-soft">{WORDS.group[standing].about}</p>
            <ul className="mt-3">{group.map((item) => <Item key={item.id} item={item} />)}</ul>
          </div>
        );
      })}
    </section>
  ));
}

const button = "cursor-pointer rounded-md py-1 text-[15px] underline decoration-navy/25 underline-offset-4 hover:decoration-navy disabled:opacity-50";

function Item({ item }: { item: RecallItem }) {
  const router = useRouter();
  const [isSaving, save] = useTransition();
  const [hasFailed, setFailed] = useState(false);
  const change = (init: RequestInit) => save(async () => {
    const res = await fetch(`/api/recall/${encodeURIComponent(item.id)}`, init).catch(() => null);
    // One that is gone already isn't on the new list either.
    setFailed(!res || (!res.ok && res.status !== 404));
    router.refresh();
  });
  const say = (what: "known" | "again") => change({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ say: what }) });
  // The server's clock and theirs can be a day apart here, and theirs is right.
  const when = item.dueAt === null ? null : item.dueAt <= item.lastAt + 1000 || isPast(item.dueAt) ? WORDS.comesNext : WORDS.comesBack(day(item.dueAt));
  return (
    <li data-item={item.id} className="border-t border-navy/12 py-5">
      <p className="text-[18px] leading-snug">{item.question}</p>
      {item.slide && <p className="mt-1 text-[15px] text-navy-soft">{WORDS.slide(item.slide.order, item.slide.title)}</p>}
      {item.picked && item.standing === "shaky" && <p className="mt-1 text-[15px] text-navy-soft">{WORDS.picked(item.picked)}</p>}
      {/* Closed at first: reading the answer now would spoil the question later. */}
      <details className="mt-1 text-[15px]"><summary className="w-fit cursor-pointer text-navy-soft">{WORDS.show}</summary><p className="mt-1">{item.answer}</p></details>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1">
        {when && <span suppressHydrationWarning className="mr-auto text-[15px] text-navy-soft">{when}</span>}
        {item.standing !== "known" && <button type="button" disabled={isSaving} onClick={() => say("known")} className={button}>{WORDS.know}</button>}
        <button type="button" disabled={isSaving} onClick={() => say("again")} className={button}>{WORDS.again}</button>
        <button type="button" disabled={isSaving} onClick={() => change({ method: "DELETE" })} className={button}>{WORDS.remove}</button>
      </div>
      {hasFailed && <p role="alert" className="mt-1 text-[15px]">{WORDS.failed}</p>}
    </li>
  );
}

const isPast = (ms: number) => ms <= Date.now();
