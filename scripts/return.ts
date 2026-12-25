// What only the real model can show about coming back (docs/design/return.md), run by hand in about a minute:
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx --env-file=.env.local scripts/return.ts ["a topic to plan"]
// 1. A course that failed is planned again through its own button's route: is it the same course, does it have units now, and
//    are they about what was asked? It stops at the plan; no slides are made.
// 2. A student who has been through unit 1 opens unit 2: his first words there, and how long they took. They should go on from
//    unit 1, not greet somebody new and not teach unit 1 again.
import { eq } from "drizzle-orm";
import type { Lesson } from "../lib/types";
import { liveCourse, seconds, show, targetsOnSlide } from "./live-courses";

const { db, courses, mapUnits, maps, places, slides } = await import("../lib/db");
const { copy } = await import("../lib/copy");
const { createMap, readMap, setMap } = await import("../lib/roadmap/store");
const { INSTALL } = await import("../lib/roadmap/visitor");
const { POST } = await import("../app/api/maps/[id]/again/route");
const { openUnit } = await import("../app/learn/[sessionId]/unit");
const { teach } = await import("../lib/agents/teacher");
const { createSession, getSession, warmedUp } = await import("../lib/sessions");

const topic = process.argv[2] ?? "why the sea rises and falls twice a day";
const print = console.log;

async function planAgain() {
  const id = await createMap({ topic, title: topic, owner: INSTALL, catalog: null });
  await setMap(id, { status: "failed", error: copy.maps.error.planFailed });
  const began = performance.now();
  const res = await POST(new Request("http://localhost/again", { method: "POST", body: "{}" }), { params: Promise.resolve({ id }) });
  if (res.status !== 202) return `## A failed course, planned again\nThe button answered ${res.status}: ${await res.text()}`;
  for (;;) {
    const map = await readMap(id);
    if (map && map.status !== "planning") {
      const all = await db.select({ id: maps.courseId }).from(maps).where(eq(maps.topic, topic));
      return [`## A failed course, planned again: ${map.status} after ${seconds(performance.now() - began)}, ${all.length} course${all.length === 1 ? "" : "s"} on it (it should be 1)`,
        map.error, ...map.units.map((u) => `${u.n}. ${u.title}: ${u.about}\n   ${u.sections.join(" / ")}`)].filter(Boolean).join("\n");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function secondUnit() {
  const courseId = await liveCourse("biology");
  const all = await db.select({ id: slides.id, title: slides.title }).from(slides).where(eq(slides.courseId, courseId)).orderBy(slides.order);
  const half = Math.ceil(all.length / 2), day = 24 * 3600_000;
  const units = [all.slice(0, half), all.slice(half)];
  const [{ title }] = await db.select({ title: courses.title }).from(courses).where(eq(courses.id, courseId));
  await db.insert(maps).values({ courseId, topic: title, owner: INSTALL, status: "ready", createdAt: Date.now() - day });
  await db.insert(mapUnits).values(units.map((u, i) => ({ courseId, n: i + 1, title: u[0].title, about: "", sections: [], phase: "imported" as const, startedAt: Date.now() - day * (1 - i), slideIds: u.map((s) => s.id) })));
  const session = await createSession(courseId);
  await warmedUp(session.id);
  // Unit 1 is behind them.
  await db.insert(places).values(session.nodes.slice(0, half).map((n) => ({ sessionId: session.id, nodeId: n.id, lessonId: "before", stepId: "last", done: true })));
  const at = await openUnit((await getSession(session.id))!, 2);
  const node = session.nodes.find((n) => n.id === at?.nodeId)!;
  const began = performance.now();
  let first: number | null = null, lesson: Lesson | undefined;
  await (await teach(session.id, { nodeId: node.id, targets: await targetsOnSlide(courseId, node.order), reason: "open" }, (e) => {
    if (e.type === "lesson.step") first ??= performance.now() - began;
    if (e.type === "lesson.ready") lesson = e.lesson;
  })).finished;
  return [`## Unit 2 opened: slide ${node.label}, "${node.title}" (unit 1 had ${half} slides). His first step after ${seconds(first)}`, ...(lesson?.steps ?? []).map(show)].join("\n");
}

const [second, again] = await Promise.allSettled([secondUnit(), planAgain()]);
for (const x of [again, second]) print(`\n${x.status === "fulfilled" ? x.value : `Failed: ${x.reason instanceof Error ? x.reason.message : String(x.reason)}`}`);
process.exit(0);
