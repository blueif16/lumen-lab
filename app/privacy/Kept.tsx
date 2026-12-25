"use client";
// The part of the page where things are deleted. Every button asks once more, in its own place, and says what goes with it.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { WORDS as LIBRARY } from "@/app/library/words";
import { Markdown } from "@/components/deck/Markdown";
import * as api from "@/components/site/api";
import { useMe } from "@/components/site/Avatar";
import type { Kept as Holding } from "@/lib/account/kept";
import { WORDS } from "./words";

const w = WORDS.remove, KIND = LIBRARY.kind;
const remove = async (url: string, body?: unknown): Promise<string | null> => {
  const res = await fetch(url, { method: "DELETE", ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }).catch(() => null);
  if (res?.ok) return null;
  return ((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? w.failed;
};

/** `takes`: what goes, said before the second press. */
function Delete({ press, takes, label, go }: { press: string; takes: string; label: string; go: () => Promise<string | null> }) {
  const [state, setState] = useState<"idle" | "asking" | "working">("idle");
  const [why, setWhy] = useState<string | null>(null);
  const yes = async () => {
    setState("working");
    setWhy(await go());
    setState("idle");
  };
  if (state === "idle") {
    return (
      <div>
        <button type="button" aria-label={label} onClick={() => { setWhy(null); setState("asking"); }} className="corner-link cursor-pointer text-[16px]">{press}</button>
        {why && <p role="alert" className="mt-2 max-w-md text-[16px] leading-snug text-byrne-red-ink">{why}</p>}
      </div>
    );
  }
  return (
    <div role="group" aria-label={label} className="basis-full rounded-2xl bg-paper-raised px-5 py-4">
      <p className="max-w-xl text-[16px] leading-relaxed">{takes}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" autoFocus disabled={state === "working"} onClick={yes} className="h-11 cursor-pointer rounded-full bg-navy px-6 text-[16px] font-semibold text-paper disabled:cursor-default disabled:opacity-60">{w.sure}</button>
        <button type="button" disabled={state === "working"} onClick={() => setState("idle")} className="h-11 cursor-pointer rounded-full border border-navy/25 px-6 text-[16px] font-semibold disabled:cursor-default disabled:opacity-60">{w.keep}</button>
      </div>
    </div>
  );
}

const Row = ({ children }: { children: ReactNode }) => <li className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-navy/10 py-3.5">{children}</li>;
/** Its own words, as wide as the row leaves them, so the button stays at the row's end. */
const what = "min-w-0 flex-1 basis-40 text-[17px] [overflow-wrap:anywhere]";
const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="mt-12"><h3 className="font-display text-[26px] leading-tight">{title}</h3>{children}</section>;

export function Kept({ kept, guest }: { kept: Holding; guest: boolean }) {
  const router = useRouter();
  const [, setMe] = useMe();
  const [gone, setGone] = useState(false);
  const [listed, setListed] = useState<{ said: string; ok: boolean } | null>(null);
  // The page is read again, so what's gone leaves the list.
  const take = async (url: string) => {
    const why = await remove(url);
    if (!why) router.refresh();
    return why;
  };
  // This browser is somebody new now, in the corner of the page too.
  const all = async () => {
    const why = await take("/api/account");
    if (why) return why;
    const now = await api.getMe().catch(() => null);
    if (now?.ok) setMe(now.body);
    setGone(true);
    return null;
  };
  const offList = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const why = await remove("/api/mailing-list", { email: String(new FormData(e.currentTarget).get("email") ?? "") });
    setListed({ said: why ?? w.listDone, ok: !why });
  };
  const remembers = kept.wishes || kept.asked;
  return (
    <>
      {kept.courses.length > 0 && (
        <Part title={w.courses}>
          <ul className="mt-3 border-t border-navy/10">
            {kept.courses.map((c) => (
              <Row key={c.id}>
                <span className={what}>{c.title}</span>
                <Delete press={w.press} label={`${w.press}: ${c.title}`} takes={c.own ? w.own : w.library} go={() => take(`/api/courses/${c.id}`)} />
              </Row>
            ))}
          </ul>
        </Part>
      )}
      {kept.saved.length > 0 && (
        <Part title={w.saved}>
          <ul className="mt-3 border-t border-navy/10">
            {kept.saved.map((s) => (
              <Row key={s.id}>
                <span className={`${what} [&_:is(.md,p)]:inline`}>
                  <span className="mr-2.5 text-navy-soft">{KIND[s.kind]}</span>{s.tex ? <Markdown text={`$${s.tex}$`} /> : s.title}
                </span>
                <Delete press={w.press} label={`${w.press}: ${KIND[s.kind]} ${s.title}`} takes={w.savedBody} go={() => take(`/api/library/${s.id}`)} />
              </Row>
            ))}
          </ul>
        </Part>
      )}
      <Part title={w.memory}>
        {remembers ? (
          <>
            {kept.wishes && <p className="mt-3 max-w-xl whitespace-pre-line rounded-2xl bg-paper-raised px-5 py-4 text-[17px] leading-relaxed">{kept.wishes}</p>}
            <div className="mt-4 flex flex-wrap items-baseline gap-x-7 gap-y-3">
              {kept.asked > 0 && <Link href="/recall" className="corner-link text-[16px]">{w.recall}</Link>}
              <Delete press={w.forget} label={w.forget} takes={w.memoryBody(kept.asked)} go={() => take("/api/account/memory")} />
            </div>
          </>
        ) : <p className="mt-2 text-[17px] text-navy-soft">{w.memoryNone}</p>}
      </Part>
      <Part title={w.list}>
        <p className="mt-2 text-[17px] text-navy-soft">{w.listBody}</p>
        <form onSubmit={offList} className="mt-4 flex max-w-xl flex-wrap gap-3">
          <input name="email" type="email" required maxLength={254} defaultValue={kept.onList ? kept.email ?? "" : ""} autoComplete="email" aria-label={w.email} placeholder={w.email}
            className="h-11 min-w-0 flex-[1_1_14rem] rounded-full border border-navy/25 bg-paper-raised px-5 text-[16px]" />
          <button type="submit" className="h-11 cursor-pointer rounded-full border border-navy/25 px-6 text-[16px] font-semibold">{w.takeOff}</button>
        </form>
        <p role="status" className={`mt-3 text-[16px] ${listed && !listed.ok ? "text-byrne-red-ink" : "text-navy-soft"}`}>{listed?.said}</p>
      </Part>
      <Part title={w.all}>
        <div className="mt-3">
          {gone ? <p role="status" className="text-[17px]">{w.gone}</p>
            : <Delete press={w.pressAll} label={w.pressAll} takes={w.allBody(!guest)} go={all} />}
        </div>
      </Part>
    </>
  );
}
