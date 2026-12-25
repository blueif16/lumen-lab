// What we keep about somebody, who else sees some of it, and how to delete it (docs/design/safety.md). An outside page like the
// others (docs/UI.md), to read and to use.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Shell } from "@/components/site/Shell";
import { currentUser } from "@/lib/account";
import { keptOf } from "@/lib/account/kept";
import { copy } from "@/lib/copy";
import { timedPage } from "@/lib/timing";
import { Kept } from "./Kept";
import { WORDS } from "./words";

export const metadata: Metadata = { title: `${WORDS.title} · ${copy.app.name}` };

const h2 = "mt-20 font-display text-[clamp(2rem,4vw,2.75rem)] leading-tight";
const text = "max-w-2xl text-[17px] leading-relaxed";

export default async function Privacy() {
  await connection(); // their own list, read on every visit
  await timedPage("/privacy"); // where its time goes, in the log (lib/timing.ts)
  const me = await currentUser();
  const kept = await keptOf(me?.id ?? null);
  return (
    <Shell at={null}>
      <main className="paper-ground grain relative">
        <div className="mx-auto max-w-3xl px-5 pt-32 pb-24 sm:px-10 sm:pt-40">
          <h1 className="font-display text-[clamp(2.75rem,6vw,4.5rem)] leading-[1] font-normal tracking-[-0.015em]">{WORDS.title}</h1>
          <p className="mt-5 max-w-2xl font-display text-[21px] leading-snug text-navy/75">{WORDS.lede}</p>

          <h2 className={h2}>{WORDS.kept.title}</h2>
          <ul className="mt-6 space-y-4">
            {WORDS.kept.items.map(([what, says]) => <li key={what} className={text}><strong className="font-semibold">{what}</strong> {says}</li>)}
          </ul>
          <p className={`mt-6 ${text}`}>{WORDS.kept.voice}</p>
          <p className={`mt-4 ${text}`}>{WORDS.kept.address}</p>

          <h2 className={h2}>{WORDS.others.title}</h2>
          <p className={`mt-5 ${text}`}>{WORDS.others.lede}</p>
          <ul className="mt-6 space-y-4">
            {WORDS.others.items.map((o) => (
              <li key={o.who} className={text}>
                <strong className="font-semibold">{o.who}</strong> {o.what}
                {[o.link, "second" in o ? o.second : null].filter((l) => typeof l === "string").map((l) => (
                  <a key={l} href={l} target="_blank" rel="noreferrer" aria-label={`${new URL(l).hostname}: ${WORDS.others.own}`} className="ml-2 text-[15px] text-navy-soft underline underline-offset-4 hover:text-navy">{new URL(l).hostname.replace(/^www\./, "")}</a>
                ))}
              </li>
            ))}
          </ul>

          <h2 id="delete" className={h2}>{WORDS.remove.title}</h2>
          <p className={`mt-5 ${text}`}>{WORDS.remove.lede}</p>
          <Kept kept={kept} guest={me?.guest ?? true} />
        </div>
      </main>
    </Shell>
  );
}
