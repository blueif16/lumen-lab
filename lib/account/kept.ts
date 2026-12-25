// What is kept about somebody, listed for the page that says so and lets them delete it (app/privacy). Reads only.
import { and, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { bareTex } from "../board/terms";
import { courses, db, first, library, mailingList, recall, sessions, shelf, users } from "../db";
import { getPrefs } from "../prefs";
import { listSavedThings } from "../widgets/library";
import type { ThingKind } from "../widgets/saved";
import type { OwnerId } from "./owner";

export interface Kept {
  courses: { id: string; title: string; /** false: one from the library, which stays for everyone else. */ own: boolean }[];
  /** What it is and its own words. A formula comes as TeX, to be drawn. */
  saved: { id: string; kind: ThingKind; title: string; tex: string | null }[];
  /** What they wrote about how to be taught, with the lines he added. */
  wishes: string;
  /** How many questions he remembers having asked them. */
  asked: number;
  email: string | null;
  onList: boolean;
}

const savedRow = ({ id, kind, title, thing }: Awaited<ReturnType<typeof listSavedThings>>[number]): Kept["saved"][number] =>
  ({ id, kind, title, tex: thing.type === "write" && thing.kind === "formula" ? bareTex(thing.text) : null });

/** Whether they have anything on /recall and on /library, for a way there. */
export async function hasKept(who: OwnerId): Promise<{ asked: boolean; saved: boolean }> {
  if (!who) return { asked: false, saved: false };
  const [asked, saved] = await Promise.all([
    first(db.select({ id: recall.id }).from(recall).where(eq(recall.ownerId, who)).limit(1)),
    first(db.select({ id: library.id }).from(library).where(eq(library.ownerId, who)).limit(1)),
  ]);
  return { asked: !!asked, saved: !!saved };
}

export async function keptOf(who: OwnerId): Promise<Kept> {
  if (!who) return { courses: [], saved: [], wishes: "", asked: 0, email: null, onList: false };
  const studied = db.select({ id: sessions.courseId }).from(sessions).where(eq(sessions.ownerId, who));
  const added = db.select({ id: shelf.courseId }).from(shelf).where(eq(shelf.userId, who));
  const [theirs, saved, own, asked, person] = await Promise.all([
    db.select({ id: courses.id, title: courses.title, catalog: courses.catalog }).from(courses)
      .where(or(and(eq(courses.ownerId, who), isNull(courses.catalog)), and(isNotNull(courses.catalog), or(inArray(courses.id, studied), inArray(courses.id, added)))))
      .orderBy(desc(courses.createdAt)),
    listSavedThings(who),
    getPrefs(who),
    first(db.select({ n: sql<number>`count(*)::int` }).from(recall).where(eq(recall.ownerId, who))),
    first(db.select({ email: users.email }).from(users).where(eq(users.id, who)).limit(1)),
  ]);
  const email = person?.email ?? null;
  const listed = email ? await first(db.select({ email: mailingList.email }).from(mailingList).where(eq(mailingList.email, email)).limit(1)) : null;
  return { courses: theirs.map(({ id, title, catalog }) => ({ id, title, own: !catalog })), saved: saved.map(savedRow), wishes: own.wishes ?? "", asked: asked?.n ?? 0, email, onList: !!listed };
}
