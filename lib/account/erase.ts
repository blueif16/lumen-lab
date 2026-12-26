// Taking things away for good, files too (docs/design/safety.md): a course, a saved thing, what he remembers, or a person
// with everything they made here. Server only.
//
// Which rows go is read from the database's own shape: every table with a session's, a board's, a course's or a person's id in
// it is gone through. A table added later goes along by itself, and tests/safety/erase.test.ts fails for one that holds none of
// these and isn't named below.
//
// Files go first and rows after them in one transaction, because the rows say which files there are: if a file can't be
// removed, everything is still there and they can try again. Work that was running when they pressed delete can still write
// something a moment later, so a run goes over the same ids once more afterwards (./erase-flow.ts).
import { createHash } from "node:crypto";
import { and, eq, getTableColumns, getTableName, inArray, is, isNotNull, isNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import { PgTable, type PgColumn } from "drizzle-orm/pg-core";
import { boards, boardSaid, courses, db, first, images, lessons, library, mailingList, maps, mapUnits, nodes, events, recall, sessions, slides, users, type Executor } from "../db";
import { lock } from "../db/shared";
import * as schema from "../db/schema";
import { isIngesting } from "../ingest/pipeline";
import { launch } from "../jobs/run";
import { partsOf, speakable } from "../lesson/timing";
import { getPrefs, savePrefs } from "../prefs";
import { INSTALL } from "../roadmap/visitor";
import { languageOf } from "../speech";
import { storage } from "../storage";
import { isIntro } from "../teaching/intro";
import { teachingOf } from "../teaching/prepared";
import type { LessonStep } from "../types";
import { VOICE_IDS, voiceFor } from "../voices";
import { eraseLateRun } from "./erase-flow";
import { newToken } from "./cookie";
import { markedIn } from "./marked";
import type { OwnerId } from "./owner";

/** What is to go, by id. */
export interface Gone {
  /** The person themselves, with all that is theirs. */
  person: string | null;
  email: string | null;
  /** Their own courses, whole. */
  courses: string[];
  /** Their study sessions, with the boards in them. */
  sessions: string[];
  boards: string[];
}

/* ---------- which rows ---------- */

const TABLES: PgTable[] = Object.values(schema).filter((t) => is(t, PgTable));
const col = (table: PgTable, ...names: string[]): PgColumn | undefined => {
  const all = getTableColumns(table) as Record<string, PgColumn>;
  return names.map((n) => all[n]).find(Boolean);
};
const personIn = (t: PgTable) => col(t, "ownerId", "userId", "owner");
/** Tables whose rows are the thing itself: their `id` is what the others point at. */
const ITSELF: Record<string, "person" | "courses" | "sessions" | "boards"> = { users: "person", courses: "courses", sessions: "sessions", boards: "boards" };
/** Keys made of parts, `ask:<session>` or `person:<id>:day`: a row goes when one of its parts is an id that goes. */
const KEYED: Record<string, string> = { limits: "key", leases: "key", spending: "key", calls: "affinityKey" };
/** Tables that say nothing about a person, or are gone through in their own way. For the test that every table is in one place. */
const ELSEWHERE: Record<string, string> = {
  services: "how each service is doing, the same for everyone",
  mailing_list: "an email somebody left: goes with the account of that email, or on its own (lib/mailing-list.ts)",
};

/** How a table's rows are found when something goes. null: nobody has said, so deleting would leave them behind. */
export function wayTo(table: PgTable): string | null {
  const name = getTableName(table);
  if (KEYED[name]) return `key ${KEYED[name]}`;
  if (ELSEWHERE[name]) return ELSEWHERE[name];
  const by = [ITSELF[name] && "id", col(table, "sessionId") && "session", col(table, "boardId") && "board", col(table, "courseId") && "course", personIn(table) && "person"].filter(Boolean);
  return by.length ? by.join(", ") : null;
}

const among = (column: PgColumn, ids: string[]) => (ids.length ? inArray(column, ids) : undefined);

async function eraseRows(gone: Gone, tx: Executor, kept: string[] = []) {
  const ids = [...gone.courses, ...gone.sessions, ...gone.boards, ...(gone.person ? [gone.person] : [])];
  if (!ids.length) return;
  // A course of the library that was made when they asked for it belongs to everyone since.
  if (gone.person) await tx.update(maps).set({ owner: INSTALL }).where(and(eq(maps.owner, gone.person), isNotNull(maps.catalog)));
  for (const table of TABLES) {
    const name = getTableName(table);
    if (ELSEWHERE[name]) continue;
    const by: (SQL | undefined)[] = [];
    if (KEYED[name]) by.push(sql`string_to_array(${col(table, KEYED[name])!}, ':') && ARRAY[${sql.join(ids.map((id) => sql`${id}`), sql`, `)}]::text[]`);
    else {
      const session = col(table, "sessionId"), board = col(table, "boardId"), course = col(table, "courseId"), person = personIn(table);
      if (session) by.push(among(session, gone.sessions));
      // A saved thing names the board it's from and stays when the board goes: it goes only when its owner says so.
      else if (board && !person) by.push(among(board, gone.boards));
      if (course) by.push(among(course, gone.courses));
      if (person && gone.person) by.push(and(eq(person, gone.person), col(table, "catalog") && isNull(col(table, "catalog")!)));
      const own = ITSELF[name];
      if (own) by.push(own === "person" ? (gone.person ? eq(col(table, "id")!, gone.person) : undefined) : among(col(table, "id")!, gone[own]));
    }
    const where = or(...by);
    if (!where) continue;
    await tx.delete(table).where(name === "images" && kept.length ? and(where, notInArray(images.id, kept)) : where);
  }
  if (gone.email) await tx.delete(mailingList).where(eq(mailingList.email, gone.email));
}

/* ---------- which files ---------- */

/** Every line he can say of a step (app/api/sessions/[id]/speech/route.ts says them by these parts). */
const linesOf = (step: LessonStep): string[] =>
  [step.say, ...(step.act?.type === "choose" ? step.act.options.map((o) => o.reply) : []), ...Object.values(step.check ?? {})].filter((s): s is string => typeof s === "string");

/** The recordings a line may have, in each of his voices: named by the voice and the words, as lib/speech.ts names them. */
function recordingsOf(text: string, slideLang: string | null): string[] {
  const lang = languageOf(text, slideLang);
  return [...new Set(VOICE_IDS.map((v) => voiceFor(lang, v)).filter((v) => v !== null))].flatMap((voice) => partsOf(text).flatMap((part) => {
    const name = createHash("sha256").update(`${voice}\n${speakable(part.text)}`).digest("hex").slice(0, 32);
    return [`speech/${name}.mp3`, `speech/${name}.json`];
  }));
}
/**
 * What he says to everybody on these slides, before he knows anything of them: the prepared lessons. Their recordings stay when
 * one student's session goes, so that the next one hears him at once. Slides that go with their course have nothing to keep.
 */
async function saidToAll(taught: { slideId: string | null; lang: string | null }[]): Promise<string[]> {
  const out: string[] = [];
  for (const [slideId, lang] of new Map(taught.map((t) => [t.slideId, t.lang]))) {
    const steps = (await teachingOf(slideId))?.prepared ?? [];
    out.push(...(steps as unknown as LessonStep[]).flatMap(linesOf).flatMap((t) => recordingsOf(t, lang)));
  }
  return out;
}
const langOf = (html: string | undefined) => html?.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null;
const PICTURE = /^pic_[0-9a-z]{6,40}$/, IMAGE = /img_[0-9a-z]{12}/g;

/** The pictures of ours that saved things show. */
const picturesIn = (saved: { widget: unknown }[]) => [...new Set(saved.flatMap((s) => JSON.stringify(s.widget ?? "").match(IMAGE) ?? []))];
/** Of `ids`, the pictures whose study session is gone already: only the saved thing still kept them. */
const leftAlone = async (ids: string[]) => (ids.length
  ? db.select({ id: images.id, file: images.file }).from(images).leftJoin(sessions, eq(sessions.id, images.sessionId)).where(and(inArray(images.id, ids), isNull(sessions.id))) : []);

async function filesOf(gone: Gone, kept: string[] = []): Promise<{ keys: string[]; folders: string[] }> {
  const ofSessions = gone.sessions.length > 0;
  const [made, asked, left, taught, said, theirs, read] = await Promise.all([
    ofSessions ? db.select({ id: images.id, file: images.file }).from(images).where(inArray(images.sessionId, gone.sessions)) : [],
    ofSessions ? db.select({ ask: events.ask }).from(events).where(inArray(events.sessionId, gone.sessions)) : [],
    markedIn(gone.sessions),
    ofSessions ? db.select({ nodeId: lessons.nodeId, steps: lessons.steps }).from(lessons).where(inArray(lessons.sessionId, gone.sessions)) : [],
    gone.boards.length ? db.select({ text: boardSaid.text, nodeId: boards.nodeId }).from(boardSaid).innerJoin(boards, eq(boards.id, boardSaid.boardId)).where(inArray(boardSaid.boardId, gone.boards)) : [],
    ofSessions ? db.select({ id: nodes.id, html: nodes.html, slideId: nodes.slideId, courseId: sessions.courseId }).from(nodes).innerJoin(sessions, eq(sessions.id, nodes.sessionId)).where(inArray(nodes.sessionId, gone.sessions)) : [],
    gone.courses.length ? db.select({ id: slides.id }).from(slides).where(inArray(slides.courseId, gone.courses)) : [],
  ]);
  const langs = new Map(theirs.map((n) => [n.id, langOf(n.html)]));
  const spoken = new Set([
    // How he begins is the same line for everybody, so its recording stays.
    ...taught.flatMap((l) => (l.steps as LessonStep[]).filter((s) => !isIntro(s.id)).flatMap(linesOf).flatMap((t) => recordingsOf(t, langs.get(l.nodeId) ?? null))),
    ...said.flatMap((s) => recordingsOf(s.text, langs.get(s.nodeId ?? "") ?? null)),
  ]);
  const heard = new Set(taught.map((l) => l.nodeId));
  for (const file of await saidToAll(theirs.filter((n) => heard.has(n.id) && !gone.courses.includes(n.courseId)).map((n) => ({ slideId: n.slideId, lang: langs.get(n.id) ?? null })))) spoken.delete(file);
  const marked = [...asked.map((e) => (e.ask as { selection?: { picture?: unknown } }).selection?.picture), ...left].filter((p): p is string => typeof p === "string" && PICTURE.test(p));
  return {
    keys: [
      ...made.filter((i) => i.file && !kept.includes(i.id)).map((i) => i.file!),
      ...marked.flatMap((id) => [`pictures/${id}.webp`, `pictures/${id}.failed`]),
      ...read.map((s) => `stills/${s.id}.webp`),
      ...spoken,
    ],
    folders: [
      ...gone.courses.flatMap((id) => [`courses/${id}`, `maps/${id}`]),
      ...(gone.person ? [`lab-assets/${gone.person}`, `incoming/${gone.person}`] : []),
    ],
  };
}

async function eraseFiles({ keys, folders }: { keys: string[]; folders: string[] }) {
  await Promise.all([...folders.map((f) => storage().removeFolder(f)), ...(keys.length ? [storage().remove(keys)] : [])]);
}

/* ---------- taking it away ---------- */

const boardsOf = async (ids: string[]) => (ids.length ? (await db.select({ id: boards.id }).from(boards).where(inArray(boards.sessionId, ids))).map((b) => b.id) : []);
const NOTHING: Gone = { person: null, email: null, courses: [], sessions: [], boards: [] };

/** `also`: what goes in the same transaction. `kept`: pictures a saved thing still shows. */
async function erase(gone: Gone, { kept = [], files = [], also }: { kept?: string[]; files?: string[]; also?: (tx: Executor) => Promise<unknown> } = {}) {
  const found = await filesOf(gone, kept);
  await eraseFiles({ ...found, keys: [...found.keys, ...files] });
  await db.transaction(async (tx) => {
    // Signing in moves rows between people: it waits for this, and this for it.
    if (gone.person) await lock(tx, "people");
    await also?.(tx);
    await eraseRows(gone, tx, kept);
  });
  // Without the email: a run's arguments are kept with it for a day.
  await launch(eraseLateRun, [{ ...gone, email: null }, kept]).catch((e: unknown) => console.error("[erase] going over it once more couldn't be started:", e));
}

/** The same ids once more, for what work that was still running wrote after they were gone. */
export async function eraseLate(gone: Gone, kept: string[] = []) {
  await eraseFiles(await filesOf(gone, kept));
  await db.transaction((tx) => eraseRows(gone, tx, kept));
}

/** A server that works on a course says so once a minute (lib/ingest/busy.ts), and the last time stays there when it's done. */
const BEING_MADE_MS = 90_000;

/** Whether a run may still be writing in it: a server said so lately, and something in it isn't finished. */
async function beingMade({ id, busyAt }: typeof courses.$inferSelect): Promise<boolean> {
  if (await isIngesting(id)) return true;
  if ((busyAt ?? 0) <= Date.now() - BEING_MADE_MS) return false;
  const [map, making, own] = await Promise.all([
    first(db.select({ status: maps.status }).from(maps).where(eq(maps.courseId, id)).limit(1)),
    db.select({ n: mapUnits.n }).from(mapUnits).where(and(eq(mapUnits.courseId, id), inArray(mapUnits.phase, ["making", "importing"]))),
    db.select({ status: slides.status }).from(slides).where(eq(slides.courseId, id)),
  ]);
  // Without a plan it is made from their slides, and before there are any its files are on their way.
  if (map ? map.status === "planning" || making.length : !own.length) return true;
  return own.some((s) => s.status !== "ready" && s.status !== "failed");
}

/**
 * One of their own courses with its slides, files and every study session in it, or a course of the library: that one stays for
 * everyone else and leaves their collection, with what they did in it. "making": it's still being made. null: it isn't theirs.
 */
export async function eraseCourse(id: string, who: OwnerId): Promise<"gone" | "making" | null> {
  const course = await first(db.select().from(courses).where(eq(courses.id, id)).limit(1));
  if (!course || (!course.catalog && course.ownerId !== who) || (course.catalog && !who)) return null;
  const own = !course.catalog;
  if (own && await beingMade(course)) return "making";
  const theirs = (await db.select({ id: sessions.id }).from(sessions).where(own ? eq(sessions.courseId, id) : and(eq(sessions.courseId, id), eq(sessions.ownerId, who!)))).map((s) => s.id);
  const saved = who ? await db.select({ widget: library.widget }).from(library).where(eq(library.ownerId, who)) : [];
  await erase({ ...NOTHING, courses: own ? [id] : [], sessions: theirs, boards: await boardsOf(theirs) }, {
    kept: picturesIn(saved),
    // What is theirs in a course that stays: its place in their collection, and what they were asked in it.
    also: own ? undefined : async (tx) => {
      for (const table of TABLES) {
        const person = personIn(table), at = col(table, "courseId");
        if (person && at && !col(table, "catalog") && getTableName(table) !== "sessions") await tx.delete(table).where(and(eq(person, who!), eq(at, id)));
      }
    },
  });
  return "gone";
}

/** One saved thing of theirs, and its picture when nothing else shows it any more. False: there's no such thing of theirs. */
export async function eraseSaved(id: string, who: OwnerId): Promise<boolean> {
  if (!who) return false;
  const [row] = await db.delete(library).where(and(eq(library.id, id), eq(library.ownerId, who))).returning();
  if (!row) return false;
  const others = picturesIn(await db.select({ widget: library.widget }).from(library).where(eq(library.ownerId, who)));
  const alone = await leftAlone(picturesIn([row]).filter((p) => !others.includes(p)));
  if (alone.length) {
    await storage().remove(alone.flatMap((p) => p.file ?? []));
    await db.delete(images).where(inArray(images.id, alone.map((p) => p.id)));
  }
  return true;
}

/** What he remembers about them: their wishes with his own lines in them, and every question they were asked. */
export async function forget(who: OwnerId) {
  if (!who) return;
  await savePrefs({ ...(await getPrefs(who)), wishes: "" }, who);
  await db.delete(recall).where(eq(recall.ownerId, who));
}

/** The person with everything they made, whether they have an account or not. Gives the browser's new token: a visitor's. */
export async function erasePerson(who: string): Promise<string> {
  const [person, theirs, own, saved] = await Promise.all([
    first(db.select({ email: users.email }).from(users).where(eq(users.id, who)).limit(1)),
    db.select({ id: sessions.id }).from(sessions).where(eq(sessions.ownerId, who)),
    db.select({ id: courses.id }).from(courses).where(and(eq(courses.ownerId, who), isNull(courses.catalog))),
    db.select({ widget: library.widget }).from(library).where(eq(library.ownerId, who)),
  ]);
  const inOwn = own.length ? await db.select({ id: sessions.id }).from(sessions).where(inArray(sessions.courseId, own.map((c) => c.id))) : [];
  const ids = [...new Set([...theirs, ...inOwn].map((s) => s.id))];
  const alone = await leftAlone(picturesIn(saved));
  await erase({ person: who, email: person?.email ?? null, courses: own.map((c) => c.id), sessions: ids, boards: await boardsOf(ids) }, {
    files: alone.flatMap((p) => p.file ?? []),
    also: alone.length ? (tx) => tx.delete(images).where(inArray(images.id, alone.map((p) => p.id))) : undefined,
  });
  return newToken();
}
