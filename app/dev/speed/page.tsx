import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { copy } from "@/lib/copy";
import { speedReport, TARGETS, type CallGroup, type Spread } from "@/lib/speed";

const t = copy.speed;
export const metadata: Metadata = { title: t.title };

const HOUR = 3_600_000;
const SINCE = { hour: HOUR, day: 24 * HOUR, all: Infinity } as const;
type Since = keyof typeof SINCE;

const time = (ms: number | null) => (ms === null ? "–" : t.seconds(ms));
const num = "py-2.5 pl-6 text-right align-baseline tabular-nums";

export default async function SpeedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const asked = (await searchParams).since;
  const since: Since = typeof asked === "string" && Object.hasOwn(SINCE, asked) ? (asked as Since) : "day";
  // eslint-disable-next-line react-hooks/purity -- a server component that runs once per request
  const report = await speedReport(Math.max(0, Date.now() - SINCE[since]));
  const { slides } = report;

  return (
    <main className="mx-auto max-w-5xl px-6 py-14">
      <h1 className="text-4xl font-semibold tracking-tight">{t.title}</h1>
      <p className="mt-3 max-w-[60ch] text-lg text-ink-dim">{t.about}</p>
      <nav className="mt-6 flex flex-wrap gap-1.5">
        {(Object.keys(SINCE) as Since[]).map((k) => (
          <Link key={k} href={`/dev/speed?since=${k}`} aria-current={k === since ? "page" : undefined}
            className={`grid h-9 place-items-center rounded-md px-3.5 text-sm ${k === since ? "bg-ink font-medium text-card" : "bg-card hover:bg-line"}`}>{t.since[k]}</Link>
        ))}
      </nav>

      <Section title={t.targets}>
        <thead><Heads names={[t.half, t.most, t.target, t.measured]} /></thead>
        <tbody>
          <Target name={t.plan} of={report.plan} limit={TARGETS.plan} />
          <Target name={t.firstSeen} of={report.firstSeen} limit={TARGETS.firstSeen} />
          <Target name={t.slideShown} of={report.slideShown} limit={TARGETS.slideShown} />
          <tr className="border-t border-line">
            <th className="py-2.5 pr-4 align-baseline font-medium">{t.goodSlides}</th>
            <td className={num} colSpan={2}>
              {slides.n ? <Verdict good={slides.good / slides.n >= TARGETS.goodSlides} bad={t.tooFew}>{t.percent(slides.good / slides.n)}</Verdict> : "–"}
            </td>
            <td className={`${num} text-ink-dim`}>{t.atLeast(t.percent(TARGETS.goodSlides))}</td>
            <td className={`${num} text-ink-dim`}>{slides.n ? t.goodSlidesOf(slides.good, slides.n, slides.repaired) : t.none}</td>
          </tr>
        </tbody>
      </Section>
      <p className="mt-10 max-w-[70ch] text-[15px] text-ink-dim">{t.twoNumbers}</p>
      <Calls title={t.byRole} groups={report.byRole.map((g) => ({ ...g, name: t.roles[g.name] }))} />
      <Calls title={t.byModel} groups={report.byModel} />

      <p className="mt-10 text-[15px] text-ink-dim">
        {t.download}{" "}
        <a className="text-ink underline underline-offset-2" href="/api/telemetry.jsonl">JSONL</a>{" / "}
        <a className="text-ink underline underline-offset-2" href="/api/telemetry.csv">CSV</a>
      </p>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-3 overflow-x-auto rounded-card border border-line bg-card px-5 py-2">
        <table className="w-full text-left text-[15px]">{children}</table>
      </div>
    </section>
  );
}
function Heads({ names }: { names: string[] }) {
  return <tr className="text-sm text-ink-dim"><td />{names.map((n) => <th key={n} className="whitespace-nowrap py-2 pl-6 text-right font-normal">{n}</th>)}</tr>;
}

function Verdict({ good, bad = t.missed, children }: { good: boolean; bad?: string; children: ReactNode }) {
  return <span className="font-semibold">{children} <span className={`text-sm font-normal ${good ? "text-slide-ink" : "text-failed-ink"}`}>{good ? t.met : bad}</span></span>;
}
function Target({ name, of, limit }: { name: string; of: Spread; limit: number }) {
  return (
    <tr className="border-t border-line">
      <th className="py-2.5 pr-4 align-baseline font-medium">{name}</th>
      <td className={num}>{of.p50 === null ? "–" : <Verdict good={of.p50 < limit}>{time(of.p50)}</Verdict>}</td>
      <td className={num}>{time(of.p90)}</td>
      <td className={`${num} text-ink-dim`}>{t.under(t.seconds(limit))}</td>
      <td className={`${num} text-ink-dim`}>{of.n || t.none}</td>
    </tr>
  );
}

function Calls({ title, groups }: { title: string; groups: CallGroup[] }) {
  const c = t.columns;
  return (
    <Section title={title}>
      <thead><Heads names={[c.calls, c.firstWord, c.whole, c.rate, c.cached, c.failed]} /></thead>
      <tbody>
        {groups.length === 0 && <tr className="border-t border-line"><td className="py-2.5 text-ink-dim" colSpan={7}>{t.none}</td></tr>}
        {groups.map((g) => (
          <tr key={g.name} className="border-t border-line">
            <th className="py-2.5 pr-4 align-baseline font-medium [overflow-wrap:anywhere]">{g.name}</th>
            <td className={num}>{g.calls}</td>
            <td className={num}><Pair of={g.firstWord} /></td>
            <td className={num}><Pair of={g.total} /></td>
            <td className={num}>{g.tokensPerSecond.p50 === null ? "–" : Math.round(g.tokensPerSecond.p50).toLocaleString("en")}</td>
            <td className={num}>{g.cached === null ? "–" : t.percent(g.cached)}</td>
            <td className={num}>{g.failed}</td>
          </tr>
        ))}
      </tbody>
    </Section>
  );
}
/** Half under the first number, 9 in 10 under the second. */
function Pair({ of }: { of: Spread }) {
  return <span className="whitespace-nowrap">{time(of.p50)}<span className="block text-sm text-ink-dim">{time(of.p90)}</span></span>;
}
