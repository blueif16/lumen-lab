// What the app costs and how fast it is, from what it already records: one Markdown report. How to read it, and which script
// answers which question: docs/NUMBERS.md.
//
//   pnpm report                 production, the last 7 days
//   pnpm report --days=1        a shorter or longer stretch
//   pnpm report --local         our own Postgres (local dev)
//   pnpm report --save          also kept as docs/numbers/<day>.md, to compare with later
//
// It only reads: one read-only transaction, and Deepgram's usage for the same days. No names, addresses or words of anybody.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { connectTo, dbTarget } from "./db-target";

const ROOT = path.resolve(import.meta.dirname, "..");
if (existsSync(path.join(ROOT, ".env.local"))) process.loadEnvFile(path.join(ROOT, ".env.local"));

/** Dollars for a million tokens, read on Dec 25, 2026: platform.claude.com/docs/en/about-claude/pricing. Look again when a model changes.
 *  Tokens put in the cache cost 2 times a plain one for an hour and 1.25 times for five minutes. Haiku costs five times as much for a prompt over 100,000. */
const CLAUDE: { model: RegExp; plain: number; cached: number; written: number; longTimes: number }[] = [
  { model: /^claude-sonnet-5-[56]/, plain: 2, cached: 0.1, written: 10, longTimes: 1 },
  { model: /^claude-haiku-5-5/, plain: 0.1, cached: 0.01, written: 0.5, longTimes: 5 },
];
/** Deepgram, the same day: deepgram.com/pricing. His voice by the million characters: Flux (Cole, and languages Aura-2 hasn't) or Aura-2. Listening by the minute, at the
 *  microphone's price: listening back to a recording costs less, so the sum is the most it can be. */
const DEEPGRAM = { fluxMillion: 45, auraMillion: 30, listenMinute: 0.0078 };

const args = process.argv.slice(2);
const days = Number(args.find((a) => a.startsWith("--days="))?.slice(7) ?? 7);
if (!(days > 0)) throw new Error("--days takes a number of days, like --days=1");
const isLocal = args.includes("--local");
const from = Date.now() - days * 86400e3;

const n = (x: number) => Math.round(x).toLocaleString("en-US");
const short = (x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e4 ? `${Math.round(x / 1e3)}k` : n(x));
const usd = (x: number) => `$${x.toFixed(2)}`;
const range = (low: number, high: number) => (usd(low) === usd(high) ? usd(low) : `${usd(low)}–${high.toFixed(2)}`);
const sec = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);
const share = (part: number, all: number) => (all ? `${Math.round((100 * part) / all)}%` : "–");
const table = (head: string[], rows: string[][]) => (rows.length
  ? [`| ${head.join(" | ")} |`, `|${head.map((_, i) => (i ? "---:" : "---")).join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n")
  : "Nothing in this stretch.");

interface Calls {
  day: string; role: string; model: string; whose: string; is_long: boolean; calls: number; prompt: number; cached: number; written: number;
  hour: number; minutes: number; unknown: number; first_sum: number; first_n: number; whole_sum: number; ok: number; retries: number;
}
interface Sum { calls: number; fresh: number; cached: number; written: number; low: number; high: number; firstSum: number; firstN: number; wholeSum: number; ok: number; retries: number }

/** Calls added up by whatever `by` says. Low and high differ only for calls that didn't say what they saved: all of it plain, or all of it for an hour. */
function add(rows: Calls[], by: (r: Calls) => string): Map<string, Sum> {
  const sums = new Map<string, Sum>();
  for (const r of rows) {
    const s = sums.get(by(r)) ?? { calls: 0, fresh: 0, cached: 0, written: 0, low: 0, high: 0, firstSum: 0, firstN: 0, wholeSum: 0, ok: 0, retries: 0 };
    sums.set(by(r), s);
    const p = CLAUDE.find((c) => c.model.test(r.model));
    const fresh = r.prompt - r.cached;
    if (p) {
      const each = (r.is_long ? p.longTimes : 1) / 1e6;
      const known = (fresh + r.hour + 0.25 * r.minutes) * p.plain + r.cached * p.cached + r.written * p.written;
      s.low += known * each;
      s.high += (known + r.unknown * p.plain) * each;
    }
    s.calls += r.calls; s.fresh += fresh; s.cached += r.cached; s.written += r.written; s.firstSum += r.first_sum; s.firstN += r.first_n;
    s.wholeSum += r.whole_sum; s.ok += r.ok; s.retries += r.retries;
  }
  return new Map([...sums].sort((a, b) => b[1].high - a[1].high || b[1].calls - a[1].calls));
}
const tokenCells = (s: Sum) => [n(s.calls), short(s.fresh), short(s.cached), share(s.cached, s.cached + s.fresh), short(s.written), range(s.low, s.high)];

/** Characters spoken and minutes listened to on Deepgram's own books, a day at a time. null: no key, or no answer. */
interface Spoken { day: string; flux: number; aura: number; spoken: number; minutes: number }
const voiceCostOf = (d: Pick<Spoken, "flux" | "aura">) => (d.flux * DEEPGRAM.fluxMillion + d.aura * DEEPGRAM.auraMillion) / 1e6;
async function deepgram(): Promise<Spoken[] | null> {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) return null;
  const get = async (route: string) => {
    const res = await fetch(`https://api.deepgram.com/v1/${route}`, { headers: { Authorization: `Token ${key}` }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`Deepgram answered ${res.status}`);
    return res.json();
  };
  try {
    const [{ projects }, models] = (await Promise.all([get("projects"), get("models")])) as [{ projects: { project_id: string }[] }, { tts: { uuid: string }[] }];
    // Its list has the older voices only, so whatever else spoke is Flux.
    const older = new Set(models.tts.map((m) => m.uuid));
    const day = (t: number) => new Date(t).toISOString().slice(0, 10);
    const { results } = (await get(`projects/${projects[0].project_id}/usage/breakdown?start=${day(from)}&end=${day(Date.now())}&grouping=models`)) as
      { results: { hours: number; tts_characters: number; requests: number; grouping: { start: string; models: string[] | null } }[] };
    const byDay = new Map<string, Spoken>();
    for (const r of results) {
      const d = byDay.get(r.grouping.start) ?? { day: r.grouping.start, flux: 0, aura: 0, spoken: 0, minutes: 0 };
      byDay.set(d.day, d);
      d.minutes += r.hours * 60;
      if (!r.tts_characters) continue;
      d[r.grouping.models?.some((m) => older.has(m)) ? "aura" : "flux"] += r.tts_characters;
      d.spoken += r.requests;
    }
    return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  } catch (e) {
    console.error("Deepgram's usage is missing:", e instanceof Error ? e.message : e);
    return null;
  }
}

async function main() {
  const target = dbTarget(isLocal ? [] : ["--supabase"]);
  const usage = deepgram();
  const db = await connectTo(target);
  const ask = async <T>(sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows as T[];
  try {
    await db.query("BEGIN READ ONLY");
    await db.query("SET LOCAL statement_timeout = '20s'");
    // Ahead: work on a course that nobody waits for. In a session: whose it is, by the mark our own checks leave (scripts/guests.ts).
    const calls = await ask<Calls>(`
      SELECT to_char(to_timestamp(c.created_at / 1000.0) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, c.role, c.served_model AS model,
        CASE WHEN c.affinity_key NOT LIKE '%:s\\_%' THEN 'made ahead, for everyone' WHEN u.check_run IS NOT NULL THEN 'our own checks'
             WHEN u.id IS NULL OR u.before_mark THEN 'not known' ELSE 'people' END AS whose,
        coalesce(c.prompt_tokens, 0) > 100000 AS is_long, count(*)::int AS calls,
        coalesce(sum(c.prompt_tokens), 0)::float8 AS prompt, coalesce(sum(c.cached_prompt_tokens), 0)::float8 AS cached,
        coalesce(sum(c.completion_tokens), 0)::float8 AS written,
        coalesce(sum(c.saved_hour_tokens), 0)::float8 AS hour, coalesce(sum(c.saved_minutes_tokens), 0)::float8 AS minutes,
        coalesce(sum(c.prompt_tokens - coalesce(c.cached_prompt_tokens, 0)) FILTER (WHERE c.saved_hour_tokens IS NULL), 0)::float8 AS unknown,
        coalesce(sum(c.client_ttft_ms), 0)::float8 AS first_sum, count(c.client_ttft_ms)::int AS first_n,
        coalesce(sum(c.total_ms) FILTER (WHERE c.status = 'ok'), 0)::float8 AS whole_sum, count(*) FILTER (WHERE c.status = 'ok')::int AS ok,
        coalesce(sum(c.retries), 0)::int AS retries
      FROM lumen.calls c
      LEFT JOIN lumen.sessions s ON s.id = split_part(c.affinity_key, ':', 2)
      LEFT JOIN lumen.users u ON u.id = s.owner_id
      WHERE c.created_at >= $1 GROUP BY 1, 2, 3, 4, 5`, [from]);
    const errors = await ask<{ error: string; n: number }>(`SELECT coalesce(left(error, 110), status) AS error, count(*)::int AS n FROM lumen.calls
      WHERE created_at >= $1 AND status <> 'ok' GROUP BY 1 ORDER BY 2 DESC LIMIT 6`, [from]);
    const [plays] = await ask<{ played: number; failed: number }>(`SELECT count(DISTINCT id) FILTER (WHERE status = 'ready')::int AS played, count(DISTINCT id) FILTER (WHERE status = 'failed')::int AS failed
      FROM lumen.lessons WHERE created_at >= $1 AND aside IS NULL`, [from]);
    const [kept] = await ask<{ kept: number; open: number }>(`SELECT count(*) FILTER (WHERE steps IS NOT NULL)::int AS kept, count(*) FILTER (WHERE steps IS NULL)::int AS open FROM lumen.prepared_lessons`);
    const checks = await ask<{ kind: string; verdict: string; outcome: string; n: number; ms: number }>(`SELECT kind, verdict, outcome, count(*)::int AS n, avg(ms)::float8 AS ms
      FROM lumen.checks WHERE created_at >= $1 GROUP BY 1, 2, 3 ORDER BY 1, 4 DESC`, [from]);
    const services = await ask<{ name: string; state: string; since: string }>(`SELECT name, state, to_char(to_timestamp(since / 1000.0) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS since FROM lumen.services ORDER BY 1`);
    const counted = await ask<{ day: string; cents: number }>(`SELECT to_char(to_timestamp(starts / 1000.0) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, (amount / 1000.0)::float8 AS cents
      FROM lumen.spending WHERE key = 'app:day' ORDER BY starts DESC LIMIT 2`);
    const recordings = isLocal ? [] : await ask<{ n: number; mb: number; fresh: number }>(`SELECT count(*)::int AS n, coalesce(sum((metadata->>'size')::bigint) / 1e6, 0)::float8 AS mb,
      count(*) FILTER (WHERE created_at >= to_timestamp($1 / 1000.0))::int AS fresh FROM storage.objects WHERE bucket_id = $2 AND name LIKE 'speech/%.mp3'`, [from, process.env.SUPABASE_BUCKET ?? "lumen"]);
    await db.query("ROLLBACK");

    const claude = calls.filter((c) => CLAUDE.some((p) => p.model.test(c.model)));
    const others = add(calls.filter((c) => c.model && !claude.includes(c)), (r) => r.model);
    const all = add(claude, () => "all").get("all");
    const voice = await usage;
    const voiceCost = voice?.reduce((a, d) => a + voiceCostOf(d), 0) ?? 0, listenCost = (voice?.reduce((a, d) => a + d.minutes, 0) ?? 0) * DEEPGRAM.listenMinute;
    const live = calls.filter((c) => c.role === "lesson" && c.whose !== "made ahead, for everyone").reduce((a, c) => a + c.ok, 0);
    const ahead = calls.filter((c) => c.role === "lesson" && c.whose === "made ahead, for everyone").reduce((a, c) => a + c.ok, 0);
    const today = new Date().toLocaleDateString("en-CA"); // our own day, as in the docs
    const speed = [...add(claude, (r) => r.role)].filter(([, s]) => s.ok).map(([role, s]) => [role, s.firstN ? sec(s.firstSum / s.firstN) : "–", sec(s.wholeSum / s.ok), n(s.retries), n(s.calls - s.ok)]);

    const report = `# Numbers, ${today}

${isLocal ? "Our own Postgres" : "Production"}, the last ${days} day${days === 1 ? "" : "s"}. Averages, days in UTC, list prices of Dec 25, 2026. How to read this: docs/NUMBERS.md.

## In short

- **Claude: ${all ? range(all.low, all.high) : "$0"}** for ${n(all?.calls ?? 0)} calls. ${all ? `${share(all.cached, all.cached + all.fresh)} of what it read came out of the cache.` : ""}
- **Deepgram: ${voice ? `${usd(voiceCost)} for his voice and at most ${usd(listenCost)} for listening` : "not known (no answer from Deepgram)"}**.
- **Lessons:** ${n(plays.played)} opened, ${n(live)} of them written while somebody waited; ${n(ahead)} written ahead. ${n(kept.kept)} slides have a kept lesson now.

## Claude by task

${table(["Task", "Calls", "New tokens", "From the cache", "Cached", "Written", "Cost"], [...add(claude, (r) => `${r.role} (${r.model.includes("sonnet") ? "Sonnet" : "Haiku"})`)].map(([k, s]) => [k, ...tokenCells(s)]))}

## Claude by day

${table(["Day", "Calls", "New tokens", "From the cache", "Cached", "Written", "Cost"], [...add(claude, (r) => r.day)].sort((a, b) => a[0].localeCompare(b[0])).map(([k, s]) => [k, ...tokenCells(s)]))}

## Who it was for

${table(["For", "Calls", "New tokens", "From the cache", "Cached", "Written", "Cost"], [...add(claude, (r) => r.whose)].map(([k, s]) => [k, ...tokenCells(s)]))}

## Claude's speed

${table(["Task", "First word after", "All of it after", "Tried again", "Not ok"], speed)}

What a student waits for, route by route: \`pnpm timings prod --since=1h\`.

## His voice and listening

${voice ? table(["Day", "Characters in Flux", "In Aura-2", "Sentences", "Minutes listened", "Cost, at most"], voice.map((d) => [d.day, n(d.flux), n(d.aura), n(d.spoken), n(d.minutes), usd(voiceCostOf(d) + d.minutes * DEEPGRAM.listenMinute)])) : "Deepgram gave no answer."}

These are the whole Deepgram account, local tests too.${recordings.length ? ` Kept recordings: ${n(recordings[0].n)} sentences, ${n(recordings[0].mb)} MB, ${n(recordings[0].fresh)} of them new in this stretch.` : ""}

## Checks of what he says

${table(["Checked", "Verdict", "What became of it", "How many", "Took"], checks.map((c) => [c.kind, c.verdict, c.outcome, n(c.n), sec(c.ms)]))}

## Health

- Services now: ${services.map((s) => `${s.name} ${s.state} since ${s.since}`).join("; ") || "nothing recorded"}.
- What went wrong with calls: ${errors.map((e) => `${e.n}× ${e.error.replace(/\s+/g, " ")}`).join("; ") || "nothing"}.
- Our own counter for the daily limit: ${counted.map((c) => `${c.day} ${usd(c.cents / 100)}`).join(", ") || "nothing"}. It uses average prices, and what is made ahead for our shared courses isn't in it. Until Dec 25, 2026 kept lessons and recordings were counted too.${others.size ? `\n- Other models, without a price here: ${[...others].map(([k, s]) => `${k} ${n(s.calls)} calls`).join(", ")}.` : ""}
`;
    console.log(report);
    if (args.includes("--save")) {
      const file = path.join(ROOT, "docs/numbers", `${today}${isLocal ? "-local" : ""}.md`);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, report);
      console.error(`Kept as ${path.relative(ROOT, file)}`);
    }
  } finally {
    await db.end();
  }
}

main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
