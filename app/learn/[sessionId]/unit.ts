// A lesson opened on purpose at one place: "Study unit 2" on the course's page carries the unit's number to it (?unit=2), and a slide
// that was pressed there carries its id (?slide=sl_x). The session may be older than those slides, so they are taken in first; then this
// says which slide the lesson opens on
// (docs/design/return.md, "A unit is opened").
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { courses, db, first, nodes, places, recall, slides, trail } from "@/lib/db";
import type { UnitOpened } from "@/components/deck/opened";
import { ownedBy } from "@/lib/account/owner";
import { getPrefs } from "@/lib/prefs";
import { readMap } from "@/lib/roadmap/store";
import { refreshSession, type SessionRow } from "@/lib/sessions";

type NodeOf = { id: string; parentId: string | null; slideId: string | null; kind: "trunk" | "branch"; order: number };

/** The teacher's slide a node is, or grew from. */
function rootOf(all: Map<string, NodeOf>, id: string): string | null {
  let n = all.get(id);
  for (let hops = 0; n && hops < 50; hops++) {
    if (n.kind === "trunk") return n.id;
    n = n.parentId ? all.get(n.parentId) : undefined;
  }
  return null;
}

/**
 * Where a unit opens. `unit`: its slides in the session, in order. `visited`: every node they were on, oldest first. Where
 * they stopped in this unit, unless they had finished that slide: then the next one they haven't. Never opened, or all
 * finished: its first slide.
 */
export function whereInUnit(unit: string[], visited: { nodeId: string; root: string | null }[], done: Set<string>): string {
  const last = visited.findLast((v) => v.root !== null && unit.includes(v.root));
  if (last && !done.has(last.root!)) return last.nodeId;
  const from = last ? unit.indexOf(last.root!) + 1 : 0;
  return [...unit.slice(from), ...unit.slice(0, from)].find((id) => !done.has(id)) ?? unit[0];
}

const nodesOf = (sessionId: string): Promise<NodeOf[]> =>
  db.select({ id: nodes.id, parentId: nodes.parentId, slideId: nodes.slideId, kind: nodes.kind, order: nodes.order }).from(nodes).where(eq(nodes.sessionId, sessionId));

/** null: the course has no such unit that can be studied, so the lesson opens as it always does. */
export async function openUnit(session: SessionRow, n: number): Promise<UnitOpened | null> {
  const unit = (await readMap(session.courseId))?.units.find((u) => u.n === n);
  return unit?.status === "ready" ? openAt(session, unit.slideIds, whereInUnit) : null;
}

/** The slide they pressed, whatever else they've seen of the course. null: this course has no such slide that can be studied. */
export const openSlide = (session: SessionRow, slideId: string): Promise<UnitOpened | null> => openAt(session, [slideId], ([node]) => node);

async function openAt(session: SessionRow, slideIds: string[], pick: typeof whereInUnit): Promise<UnitOpened | null> {
  const [ready, course] = await Promise.all([
    db.select({ id: slides.id }).from(slides).where(and(eq(slides.courseId, session.courseId), inArray(slides.id, slideIds), eq(slides.status, "ready"))).orderBy(asc(slides.order)),
    first(db.select({ version: courses.latestPackVersion }).from(courses).where(eq(courses.id, session.courseId)).limit(1)),
  ]);
  let all = await nodesOf(session.id);
  const has = (slideId: string) => all.some((x) => x.kind === "trunk" && x.slideId === slideId);
  // The session was begun before the unit was made. Two tabs that open it at once add its slides once (lib/sessions.ts).
  if (!ready.length) return null;
  if (ready.some((s) => !has(s.id)) || (course?.version && course.version !== session.packVersion)) {
    await refreshSession(session.id);
    all = await nodesOf(session.id);
  }
  const mine = ready.flatMap((s) => all.filter((x) => x.kind === "trunk" && x.slideId === s.id).map((x) => x.id));
  if (!mine.length) return null;

  const [moves, kept, prefs, asked] = await Promise.all([
    db.select({ nodeId: trail.nodeId }).from(trail).where(eq(trail.sessionId, session.id)).orderBy(asc(trail.id)),
    db.select({ nodeId: places.nodeId, done: places.done }).from(places).where(eq(places.sessionId, session.id)),
    getPrefs(session.ownerId),
    db.select({ slideId: recall.slideId, step: recall.step, dueAt: recall.dueAt, lastAt: recall.lastAt, offeredAt: recall.offeredAt }).from(recall)
      .where(and(ownedBy(recall.ownerId, session.ownerId), eq(recall.courseId, session.courseId), isNotNull(recall.dueAt))),
  ]);
  const byId = new Map(all.map((x) => [x.id, x]));
  const visited = [...kept.map((p) => p.nodeId), ...moves.map((m) => m.nodeId)].map((nodeId) => ({ nodeId, root: rootOf(byId, nodeId) }));
  const nodeId = pick(mine, visited, new Set(kept.filter((p) => p.done).map((p) => p.nodeId)));
  const opening = all.filter((x) => x.kind === "trunk").sort((a, b) => a.order - b.order)[0];
  const slideId = byId.get(nodeId)?.slideId ?? null;
  return {
    nodeId,
    begins: prefs.teaching && !visited.some((v) => v.nodeId === nodeId),
    untouched: !visited.length && nodeId === opening?.id,
    // One to tap is only asked on its own slide.
    waiting: asked.filter((r) => r.step.act?.type === "choose" || r.slideId === slideId).map(({ dueAt, lastAt, offeredAt }) => ({ dueAt, lastAt, offeredAt })),
  };
}
