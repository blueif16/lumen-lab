// Where the time goes, from what the app already logs (lib/timing.ts): per route, page or Workflow step, how many requests
// there were, the average time until the answer started and until it was over, and the average of each part of it.
//   pnpm timings [local|prod] [--since=1h] [--only=ask,lessons]
// local: the lines this machine's server kept in <data>/timings.log (LEARNEASE_DATA_DIR, else the one the dev server running
// in this folder was given, else ./data). prod: Vercel's
// function logs of lumen-lab (`vercel logs`, so the CLI must be logged in to team blueif23). Nothing is written anywhere.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const where = args.find((a) => a === "local" || a === "prod") ?? "local";
const since = args.find((a) => a.startsWith("--since="))?.slice(8) ?? "1h";
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",").filter(Boolean) ?? [];

/** "90s", "15m", "1h", "2d" in ms. */
function ms(text: string): number {
  const m = /^(\d+(?:\.\d+)?)(s|m|h|d)$/.exec(text);
  if (!m) throw new Error(`--since takes a time like 30m, 1h or 2d, not "${text}"`);
  return Number(m[1]) * { s: 1e3, m: 60e3, h: 3600e3, d: 86400e3 }[m[2] as "s" | "m" | "h" | "d"];
}

/** The data folder: ours, or the one the dev server running in this folder was started with (Linux keeps it in /proc). */
function dataDir(): string {
  if (process.env.LEARNEASE_DATA_DIR) return process.env.LEARNEASE_DATA_DIR;
  try {
    for (const pid of readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
      try {
        if (readlinkSync(`/proc/${pid}/cwd`) !== process.cwd()) continue;
        const set = readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").find((e) => e.startsWith("LEARNEASE_DATA_DIR="));
        if (set) return set.slice("LEARNEASE_DATA_DIR=".length);
      } catch { /* not ours to read */ }
    }
  } catch { /* no /proc here */ }
  return "data";
}

function localLines(): string[] {
  const file = path.join(dataDir(), "timings.log");
  if (!existsSync(file)) return [];
  const from = Date.now() - ms(since);
  return readFileSync(file, "utf8").split("\n").filter((l) => {
    const at = Date.parse(l.slice(0, 24));
    return l.includes(" [time] ") && at >= from;
  }).map((l) => l.slice(l.indexOf("[time] ")));
}

function prodLines(): string[] {
  const out = execFileSync("vercel", ["logs", "-p", "lumen-lab", "--scope", "blueif23", "--since", since, "--json", "-n", "5000", "-q", "time"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const row of out.split("\n")) {
    if (!row.trim()) continue;
    let entry: { id?: string; message?: string; logs?: { message?: string }[] };
    try { entry = JSON.parse(row); } catch { continue; }
    const messages = entry.logs?.length ? entry.logs.map((l) => l.message ?? "") : [entry.message ?? ""];
    messages.forEach((m, i) => {
      for (const l of m.split("\n")) {
        const at = l.indexOf("[time] ");
        if (at < 0) continue;
        const key = `${entry.id}:${i}:${l}`;
        if (!seen.has(key)) { seen.add(key); lines.push(l.slice(at)); }
      }
    });
  }
  return lines;
}

interface Row { name: string; status: string; head: number; end: number; cold: boolean; parts: Map<string, { n: number; ms: number }> }

/** Parts of a part, already inside another one's time: a query's wait for its connection, a model call's first word. */
const INSIDE = /^(db\.(wait|new)|model\.(ttft|gpu|cached%)|first\.)/;
/** What the parts don't explain: the request's time less its parts' time, none when its parts ran side by side. */
const otherOf = (r: Row) => Math.max(0, r.end - [...r.parts].filter(([k]) => !INSIDE.test(k)).reduce((a, [, p]) => a + p.ms, 0));

/** One line: `[time] <METHOD path | step name> <status> head=.. end=.. part=n/ms ... [cold]`. */
function parse(line: string): Row | null {
  const words = line.split(" ").slice(1);
  const statusAt = words.findIndex((w) => /^(\d{3}|-)$/.test(w));
  if (statusAt < 1) return null;
  const row: Row = { name: words.slice(0, statusAt).join(" "), status: words[statusAt], head: 0, end: 0, cold: false, parts: new Map() };
  for (const w of words.slice(statusAt + 1)) {
    if (w === "cold") row.cold = true;
    const m = /^([\w.:%-]+)=([\d.,/]+)$/.exec(w);
    if (!m) continue;
    const [, key, value] = m;
    if (key === "head") row.head = Number(value);
    else if (key === "end") row.end = Number(value);
    else if (value.includes("/")) {
      const [n, t] = value.split("/").map(Number);
      row.parts.set(key, { n, ms: t });
    } else if (key.endsWith("%")) {
      const each = value.split(",").map(Number);
      row.parts.set(key, { n: each.length, ms: each.reduce((a, b) => a + b, 0) / each.length });
    } else if (key.endsWith(".new")) row.parts.set(key, { n: Number(value), ms: 0 });
    else if (key.startsWith("first.")) row.parts.set(key, { n: 1, ms: Number(value) });
  }
  return row;
}

const lines = where === "prod" ? prodLines() : localLines();
const rows = lines.map(parse).filter((r): r is Row => !!r && (!only.length || only.some((o) => r.name.includes(o))));
if (!rows.length) {
  console.log(`No timed requests ${where === "prod" ? "in Vercel's logs" : "in this machine's timings.log"} in the last ${since}.`);
  process.exit(0);
}

const s = (x: number) => `${(x / 1000).toFixed(2)} s`;
const byName = new Map<string, Row[]>();
/** His voice is three things: a line that had to be recorded (Deepgram was asked), one read from our storage, and one from the cache in front of it (lib/storage/near.ts). */
const nameOf = (r: Row) => (/\/(speech|voice)$/.test(r.name) && /^2/.test(r.status) ? `${r.name} (${r.parts.has("tts") ? "newly recorded" : r.parts.has("storage") ? "kept, from storage" : "kept, from the cache"})` : r.name);
for (const r of rows) byName.set(nameOf(r), [...(byName.get(nameOf(r)) ?? []), r]);
console.log(`${rows.length} timed requests and steps, ${where}, last ${since}. Averages per request. A part is "how many× time", added up over its`);
console.log(`calls, which may run side by side; "other" is the time no part explains (our own code, waiting on nothing we count).\n`);
for (const [name, list] of [...byName].sort((a, b) => b[1].length - a[1].length)) {
  const avg = (f: (r: Row) => number) => list.reduce((a, r) => a + f(r), 0) / list.length;
  const keys = [...new Set(list.flatMap((r) => [...r.parts.keys()]))].filter((k) => !k.startsWith("first.")).sort();
  const parts = keys.map((k) => {
    const n = avg((r) => r.parts.get(k)?.n ?? 0);
    const count = `${n.toFixed(n < 10 ? 1 : 0)}×`;
    if (k.endsWith(".new")) return `${k} ${count}`;
    if (k.endsWith("%")) {
      const have = list.filter((r) => r.parts.has(k));
      return `${k.slice(0, -1)} ${Math.round(have.reduce((a, r) => a + r.parts.get(k)!.ms, 0) / have.length)}%`;
    }
    return `${k} ${count} ${s(avg((r) => r.parts.get(k)?.ms ?? 0))}`;
  });
  const firsts = [...new Set(list.flatMap((r) => [...r.parts.keys()]))].filter((k) => k.startsWith("first.")).sort()
    .map((k) => { const have = list.filter((r) => r.parts.has(k)); return `${k.slice(6)} ${s(have.reduce((a, r) => a + r.parts.get(k)!.ms, 0) / have.length)}`; });
  const cold = list.filter((r) => r.cold).length;
  const failed = list.filter((r) => !/^2|^3/.test(r.status)).length;
  console.log(`${name}  ×${list.length}${failed ? ` (${failed} not ok)` : ""}${cold ? ` (${cold} on a new instance)` : ""}`);
  console.log(`  answer starts ${s(avg((r) => r.head))}, over ${s(avg((r) => r.end))}`);
  parts.push(`other ${s(avg(otherOf))}`);
  console.log(`  ${parts.join(" · ")}`);
  if (firsts.length) console.log(`  first: ${firsts.join(" · ")}`);
}
