// The widget kind "timeline". What happened when, on a line to scale: they walk along it, open what happened, and place events themselves.
// Everything about it on the server's side is in this file; its frame is public/widget-frame/timeline.js and timeline.css.
//
// He writes dates as he would say them in ISO ("1817", "-44-03-15", "1969-07-20 20:17"), numbers of a unit, or no times at
// all. Here they become numbers on one line (`t`, `end`, `upto`), so the frame only has to draw. What this gives back can go
// in again: a saved widget is checked once more when it's opened.
import { z } from "zod";
import type { Kind } from "./kind";

export const TIMELINE_LIMITS = { events: [3, 16], name: 60, text: 240, why: 200, clue: 200, how: 80, point: 200, lanes: 4, from: 3 } as const;
/** What he can `call` besides an event's id, so no event may be called one of these. */
const OWN_ACTIONS = ["next", "back", "place", "again"] as const;

const words = (max: number) => z.string({ error: "a text" }).trim().min(1, "can't be empty").max(max, `at most ${max} characters`);
const maybe = (max: number) => z.string({ error: "a text" }).trim().max(max, `at most ${max} characters`).nullish().transform((s) => s || null);

/* ---------- times ---------- */

/** How exactly a date is given. The frame shows it that exactly, and two dates that could be the same are never out of order. */
type Exact = "year" | "month" | "day" | "minute" | "second";
interface Time { t: number; upto: number; exact: Exact | null; clock: boolean; text: string }

/** Milliseconds of a date in the calendar we use now, carried back. Astronomical years: 1 BC is 0. */
function utc(year: number, month = 1, day = 1, h = 0, min = 0, s = 0): number {
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(h, min, s, 0);
  return d.getTime();
}

const DATE = /^(-?\d{1,12})(?:-(\d{1,2})(?:-(\d{1,2})(?:[T ]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?Z?)?)?)?$/;
const CLOCK = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const pad = (n: number) => String(n).padStart(2, "0");

/** A date or a time of day, or what's wrong with it. Years BC are negative: "-44" is 44 BC. */
function readDate(raw: string | number): Time | string {
  let s = String(raw).trim().replace(/[−–]/g, "-");
  const bc = /^(\d{1,6})\s*(?:b\.?\s?c\.?(?:\s?e\.?)?)$/i.exec(s);
  const ad = /^(?:a\.?d\.?\s*(\d{1,4})|(\d{1,4})\s*(?:a\.?d\.?|c\.?e\.?))$/i.exec(s);
  if (bc) s = `-${bc[1]}`;
  else if (ad) s = ad[1] ?? ad[2];
  const clock = CLOCK.exec(s);
  if (clock) {
    const [h, m, sec] = [Number(clock[1]), Number(clock[2]), Number(clock[3] ?? 0)];
    if (h > 24 || m > 59 || sec > 59) return `"${raw}" is no time of day`;
    const t = utc(1970, 1, 1, h, m, sec);
    const exact = clock[3] ? "second" : "minute";
    return { t, upto: t + (exact === "second" ? 1e3 : 6e4), exact, clock: true, text: `${pad(h)}:${pad(m)}${clock[3] ? `:${pad(sec)}` : ""}` };
  }
  const d = DATE.exec(s);
  if (!d) return `"${raw}" can't be read as a date: write "1817", "1969-07", "1969-07-20", "1969-07-20 20:17", "-44" for 44 BC, or "20:17"`;
  const written = Number(d[1]);
  if (written === 0) return 'there is no year 0: 1 BC is "-1" and AD 1 is "1"';
  if (written < -20000 || written > 9999) return 'too far away for a date: leave out dates and give "unit", such as "million years", with numbers';
  const year = written < 0 ? written + 1 : written;
  const [month, day, h, min, sec] = [d[2], d[3], d[4], d[5], d[6]].map((x) => (x === undefined ? undefined : Number(x)));
  if (month !== undefined && (month < 1 || month > 12)) return `"${raw}": there is no month ${month}; a span of time is "at" and "to"`;
  if (day !== undefined && (day < 1 || day > new Date(utc(year, month! + 1, 0)).getUTCDate())) return `"${raw}": that month has no day ${day}`;
  if ((h ?? 0) > 24 || (min ?? 0) > 59 || (sec ?? 0) > 59) return `"${raw}" is no time of day`;
  const exact: Exact = sec !== undefined ? "second" : h !== undefined ? "minute" : day !== undefined ? "day" : month !== undefined ? "month" : "year";
  const t = utc(year, month, day, h, min, sec);
  const upto = { year: () => utc(year + 1), month: () => utc(year, month! + 1), day: () => t + 864e5, minute: () => t + 6e4, second: () => t + 1e3 }[exact]();
  const text = `${written}${month === undefined ? "" : `-${pad(month)}`}${day === undefined ? "" : `-${pad(day)}`}${h === undefined ? "" : ` ${pad(h)}:${pad(min!)}`}${sec === undefined ? "" : `:${pad(sec)}`}`;
  return { t, upto, exact, clock: false, text };
}

/* ---------- the data as he writes it ---------- */

const time = z.union([z.number(), z.string().trim().max(40)], { error: "a date in quotes, or a number of the unit" }).nullish();
const link = z.union([z.string().trim().min(1), z.object({ id: z.string().trim().min(1), how: maybe(TIMELINE_LIMITS.how) })], { error: 'the id of an event, or {"id", "how"}' });

const event = z.object({
  id: z.string().trim().max(24, "at most 24 characters").nullish(),
  at: time,
  to: time,
  /** His own words for the date, shown instead of ours: "around 3200 BC". */
  when: maybe(40),
  name: words(TIMELINE_LIMITS.name),
  text: words(TIMELINE_LIMITS.text),
  why: maybe(TIMELINE_LIMITS.why),
  lane: maybe(30),
  from: z.union([z.array(link), link]).nullish().transform((f) => (f === null || f === undefined ? [] : Array.isArray(f) ? f : [f])),
  /** true: it starts off the line, and they place it. */
  place: z.boolean().nullish().transform((p) => p === true),
  clue: maybe(TIMELINE_LIMITS.clue),
});

const input = z.object({
  point: words(TIMELINE_LIMITS.point),
  events: z.array(event).min(3, "3 to 16 events").max(16, "3 to 16 events"),
  unit: maybe(24),
  /** Its numbers count back from now, and these are the words for one: "{n} million years ago". */
  ago: maybe(40),
  /** Its numbers count from a start, and these are the words for one moment: "after {n} hours". Left out in English. */
  after: maybe(40),
  lang: z.string().trim().max(20).nullish(),
});

export interface TimelineEvent {
  id: string; name: string; text: string; why: string | null; clue: string | null; when: string | null; lane: string | null; place: boolean;
  at: string | number | null; to: string | number | null;
  /** On the line: ms for dates, the number itself for a unit, its place in the order for stages. `end` is null for a moment. */
  t: number; end: number | null;
  /** Up to where a date this inexact could reach: "1969" goes to the end of 1969. */
  upto: number;
  exact: Exact | null; endExact: Exact | null; ongoing: boolean;
  from: { id: string; how: string | null }[];
}
export interface TimelineData {
  point: string; events: TimelineEvent[]; scale: "dates" | "clock" | "unit" | "stages"; unit: string | null; ago: string | null; after: string | null; lang: string;
}

/** The language of its dates when he doesn't say: from the letters, else English. */
function langOf(text: string): string {
  const scripts: [RegExp, string][] = [
    [/[\u3040-\u30ff]/, "ja"], [/[\uac00-\ud7af]/, "ko"], [/[\u4e00-\u9fff]/, "zh"], [/[\u0400-\u04ff]/, "ru"], [/[\u0370-\u03ff]{3}/, "el"],
    [/[\u0600-\u06ff]/, "ar"], [/[\u0590-\u05ff]/, "he"], [/[\u0900-\u097f]/, "hi"], [/[\u0e00-\u0e7f]/, "th"],
  ];
  return scripts.find(([re]) => re.test(text))?.[1] ?? "en";
}
function langCode(lang: string | null | undefined, text: string): string {
  try {
    if (lang) return Intl.getCanonicalLocales(lang)[0];
  } catch { /* not a language: guessed below */ }
  return langOf(text);
}

const schema = input.transform((data, ctx): TimelineData => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  const { events } = data;
  const has = (v: unknown) => v !== null && v !== undefined && v !== "";
  const timed = events.filter((e) => has(e.at)).length;
  const scale = timed === 0 ? "stages" : data.unit ? "unit" : "dates";
  if (timed && timed < events.length) {
    events.forEach((e, i) => { if (!has(e.at)) issue(["events", i, "at"], 'missing: give every event an "at", or none of them for plain stages in order'); });
    return z.NEVER;
  }
  if (data.ago && !data.ago.includes("{n}")) issue(["ago"], 'the words for a time ago with {n} where the number goes: "{n} million years ago"');
  if (data.after && !data.after.includes("{n}")) issue(["after"], 'the words for one moment with {n} where the number goes: "after {n} hours"');
  if (data.ago && data.after) issue(["after"], 'the numbers count back from now ("ago") or on from a start ("after"), not both');
  for (const key of ["ago", "after"] as const) if (data[key] && scale !== "unit") issue([key], 'only with "unit" and numbers');

  /* Ids: his, or made from the name, so he can always point at an event. */
  const ids = new Set<string>();
  const idOf = events.map((e, i) => {
    if (e.id) {
      if (!/^[A-Za-z_][\w-]*$/.test(e.id)) issue(["events", i, "id"], 'a short name of letters, digits, _ and -, such as "steam"');
      else if (ids.has(e.id)) issue(["events", i, "id"], `"${e.id}" is used twice`);
      else if ((OWN_ACTIONS as readonly string[]).includes(e.id)) issue(["events", i, "id"], `"${e.id}" is an action of the timeline: use another id`);
      ids.add(e.id);
    }
    return e.id ?? "";
  });
  events.forEach((e, i) => {
    if (idOf[i]) return;
    const base = /[A-Za-z]{3,}/.exec(e.name.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))?.[0].toLowerCase().slice(0, 20) ?? `e${i + 1}`;
    let id = base;
    for (let n = 2; ids.has(id) || (OWN_ACTIONS as readonly string[]).includes(id); n++) id = `${base}${n}`;
    ids.add(id);
    idOf[i] = id;
  });

  const read = (v: string | number, path: (string | number)[]): Time | null => {
    if (scale === "unit") {
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n)) {
        issue(path, `with "unit", times are plain numbers of ${data.unit}, and "${v}" isn't one`);
        return null;
      }
      const t = data.ago ? -Math.abs(n) : n;
      return { t, upto: t, exact: null, clock: false, text: "" };
    }
    const d = readDate(v);
    if (typeof d !== "string") return d;
    issue(path, d);
    return null;
  };

  const clocks = new Set<boolean>();
  const lanes = new Set<string>();
  const out = events.map((e, i): TimelineEvent => {
    const plain = { id: idOf[i], name: e.name, text: e.text, why: e.why, clue: e.clue, when: e.when, lane: e.lane, place: e.place };
    const from = e.from.map((f) => (typeof f === "string" ? { id: f, how: null } : f)).map((f) => ({ ...f, id: ids.has(f.id) ? f.id : idOf[events.findIndex((x) => x.name === f.id)] ?? f.id }));
    if (from.length > TIMELINE_LIMITS.from) issue(["events", i, "from"], `at most ${TIMELINE_LIMITS.from}, the ones that mattered most`);
    if (scale === "stages") {
      if (has(e.to)) issue(["events", i, "to"], '"to" needs an "at"');
      return { ...plain, from, at: null, to: null, t: i, upto: i, end: null, exact: null, endExact: null, ongoing: false };
    }
    const a = read(e.at!, ["events", i, "at"]);
    const none: TimelineEvent = { ...plain, from, at: e.at!, to: null, t: 0, upto: 0, end: null, exact: null, endExact: null, ongoing: false };
    if (!a) return none;
    if (scale === "dates") clocks.add(a.clock);
    const at = scale === "unit" ? (data.ago ? Math.abs(a.t) : a.t) : a.text;
    const moment: TimelineEvent = { ...none, at, t: a.t, upto: a.upto, exact: a.exact };
    if (!has(e.to)) return moment;
    if (e.lane) lanes.add(e.lane);
    // Until now: "now", and 0 where the numbers count back from it.
    const now = typeof e.to === "string" && /^now$/i.test(e.to);
    if (data.ago && a.t < 0 && (now || Number(e.to) === 0)) return { ...moment, to: "now", end: 0, ongoing: true };
    if (now) {
      if (scale !== "dates" || a.clock) issue(["events", i, "to"], '"now" is only for dates, and for numbers with "ago"');
      return { ...moment, to: "now", end: Math.max(Date.now(), a.upto), endExact: "year", ongoing: true };
    }
    const b = read(e.to!, ["events", i, "to"]);
    if (!b) return moment;
    if (scale === "dates") clocks.add(b.clock);
    // Late in the evening to early in the morning, without a date.
    const over = a.clock && b.clock && b.t < a.t ? 864e5 : 0;
    // "1914 to 1914" is all of 1914.
    const end = b.t + over > a.t ? b.t + over : b.t === a.t && b.upto > a.t ? b.upto : null;
    if (end === null) {
      issue(["events", i, "to"], b.t === a.t ? 'the same as "at": leave "to" out for a moment' : `it ends before it starts${data.ago ? " (these numbers count back from now)" : ""}`);
      return moment;
    }
    return { ...moment, to: scale === "unit" ? e.to! : b.text, end, endExact: b.exact };
  });
  if (clocks.size > 1) issue(["events"], "some times have a date and some don't: give all of them a date, or none");
  if (lanes.size > TIMELINE_LIMITS.lanes) issue(["events"], `at most ${TIMELINE_LIMITS.lanes} lanes, and these are ${[...lanes].join(", ")}`);
  if (out.filter((e) => !e.place).length < 2) issue(["events"], 'at least 2 events without "place", so there is a line to place the others on');

  /* Times of day, written in order, that start again lower once: the night went past midnight, and the rest is the next day. */
  const drops = out.flatMap((e, i) => (i > 0 && e.t < out[i - 1].t ? [i] : []));
  if (scale === "dates" && !clocks.has(false) && drops.length === 1 && out[out.length - 1].t < out[0].t) {
    for (const e of out.slice(drops[0])) {
      e.t += 864e5;
      e.upto += 864e5;
      if (e.end !== null) e.end += 864e5;
    }
  }

  const byId = new Map(out.map((e) => [e.id, e]));
  out.forEach((e, i) => {
    for (const f of e.from) {
      const cause = byId.get(f.id);
      if (!cause) issue(["events", i, "from"], `"${f.id}" is no event here; there are: ${out.map((x) => x.id).join(", ")}`);
      else if (cause === e) issue(["events", i, "from"], "an event can't lead to itself");
      else if (cause.t >= Math.max(e.upto, e.t + 1e-9)) issue(["events", i, "from"], `"${f.id}" comes later than "${e.id}", so it can't have led to it`);
    }
  });

  return {
    point: data.point,
    events: out.map((e, i) => [e, i] as const).sort(([a, i], [b, j]) => a.t - b.t || i - j).map(([e]) => e),
    scale: scale === "dates" && clocks.has(true) ? "clock" : scale,
    unit: scale === "unit" ? data.unit : null,
    ago: scale === "unit" ? data.ago : null,
    after: scale === "unit" ? data.after : null,
    lang: langCode(data.lang, `${data.point} ${events.map((e) => `${e.name} ${e.text}`).join(" ")}`),
  };
});

/* ---------- how he writes one ---------- */

const guide = `### timeline
What happened when: 3 to 16 events on a line true to scale. They walk along it, open an event, see what led to what and how long it all took. For history, a process with durations, or plain stages in order. Write the events in order of time.

- \`point\`: one sentence on what to notice about the whole line.
- \`events\`, each with an \`id\` (a short name), a \`name\` of a few words and \`text\`, one or two sentences on what happened. \`why\` adds why it mattered.
- \`at\`: when. A date as exact as you know it: \`"1817"\`, \`"1969-07"\`, \`"1969-07-20 20:17"\`, \`"-44-03-15"\` (44 BC), \`"14:05"\` (these may run past midnight). Or numbers of a \`"unit"\` for the whole timeline: \`"unit": "hours", "after": "after {n} hours"\` and \`"at": 11\`; with \`"ago": "{n} million years ago"\` instead of \`after\` they count back from now. Leave \`at\` out everywhere for plain stages. \`when\` replaces our words for a date: \`"around 3200 BC"\`.
- \`to\` makes it a period, drawn as a bar as long as it lasted (\`"to": "now"\` if it still goes on, also with \`ago\`). \`lane\` groups periods under a name, up to 4 lanes.
- \`from\`: the ids of what led to it, up to 3, or \`{"id", "how"}\` with \`how\` in a few words.
- \`"place": true\`: it starts off the line and they place it among the others; we judge, and show its date after. For practice, on 2 to 5 events, with a \`clue\`: the reason it belongs where it does, shown when they get it wrong. The cards come in mixed order, so a \`clue\` may lean only on what its own card and the line say. A period is placed by when it begins.
- \`lang\`: the language of the dates, such as \`"de"\`; left out, English.

Its states: \`at\` (the event that's open, counted from 1 in time; 0 is the whole line; you can \`set\` it), \`event\` (its id), \`events\`, \`seen\`, and with practice \`placing\`, \`to_place\`, \`placed\`, \`first_try\`, \`shown\` (placed for them), \`mistakes\`; \`done\`. Actions: every event's id opens it, \`next\`, \`back\`, \`place\` (shows where the card goes), \`again\`. Its marks \`done\` and \`stuck\` (the same event wrong twice) come by themselves. Point at an event with \`"at": "w3.pedals"\`.

\`\`\`json
{"kind": "timeline", "title": "How the bicycle came about", "data": {
  "point": "For fifty years almost nothing happened. Then the bicycle we know was there within three.",
  "events": [
    {"id": "drais", "at": "1817", "name": "The running machine", "text": "Karl Drais puts two wheels in a row and pushes himself along with his feet."},
    {"id": "pedals", "at": "1863", "name": "Pedals", "text": "A workshop in Paris fixes pedals to the front wheel.", "why": "For the first time the feet leave the ground.", "from": ["drais"]},
    {"id": "tyre", "at": "1888", "name": "Air in the tyre", "text": "John Dunlop fills a tyre with air for his son's tricycle.", "place": true, "clue": "He did it because riding on hard wheels hurt, so people had to be riding first."},
    {"id": "craze", "at": "1890", "to": "1900", "name": "The bicycle craze", "text": "Millions buy one.", "from": [{"id": "tyre", "how": "riding no longer hurt"}]}]}, "marks": []}
\`\`\``;

export const timeline: Kind = {
  schema,
  guide,
  state: ["at", "event", "events", "seen", "placing", "to_place", "placed", "first_try", "shown", "mistakes", "done"],
  marks: ["done", "stuck"],
  offers: (spec) => {
    const events = Array.isArray(spec.data.events) ? (spec.data.events as Partial<TimelineEvent>[]) : [];
    const practice = events.some((e) => e?.place === true);
    return {
      settable: { at: { type: "number", min: 0, max: events.length } },
      actions: ["next", "back", ...(practice ? ["place", "again"] : []), ...events.flatMap((e) => (typeof e?.id === "string" && e.id ? [e.id] : []))],
    };
  },
};
