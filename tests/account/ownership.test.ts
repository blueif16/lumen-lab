// Two people on one install, through the real route handlers with their cookies: each sees only their own.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { AskEvent } from "../../lib/types";
import { biology } from "../orchestrator/courses";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-owners-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));
vi.mock("../../lib/picture", () => ({ readPicture: async () => null, startPicture: () => "pic_x", keepingPicture: async () => {} }));

const { db, courses, nodes, answers, users } = await import("../../lib/db");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const { createSession, warmedUp } = await import("../../lib/sessions");
const { newId } = await import("../../lib/ids");
const r = {
  courses: await import("../../app/api/courses/route"),
  course: await import("../../app/api/courses/[id]/route"),
  pack: await import("../../app/api/courses/[id]/pack/route"),
  uploads: await import("../../app/api/courses/[id]/uploads/route"),
  catalog: await import("../../app/api/catalog/[slug]/route"),
  sessions: await import("../../app/api/sessions/route"),
  tree: await import("../../app/api/sessions/[id]/tree/route"),
  refresh: await import("../../app/api/sessions/[id]/refresh/route"),
  speed: await import("../../app/api/sessions/[id]/speed/route"),
  trail: await import("../../app/api/sessions/[id]/trail/route"),
  ask: await import("../../app/api/sessions/[id]/ask/route"),
  lessons: await import("../../app/api/sessions/[id]/lessons/route"),
  pictures: await import("../../app/api/sessions/[id]/pictures/route"),
  promote: await import("../../app/api/answers/[id]/promote/route"),
  repair: await import("../../app/api/nodes/[id]/repair/route"),
  shown: await import("../../app/api/nodes/[id]/shown/route"),
  prefs: await import("../../app/api/prefs/route"),
  me: await import("../../app/api/me/route"),
  signup: await import("../../app/api/account/signup/route"),
  signin: await import("../../app/api/account/signin/route"),
  signout: await import("../../app/api/account/signout/route"),
};

/** A browser: its cookie goes with every request. */
function browser() {
  let token = newToken();
  const req = (method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
    new Request("http://localhost:3106/x", {
      method, headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json", ...headers },
      ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
  const take = (res: Response) => {
    const set = res.headers.get("set-cookie")?.match(new RegExp(`${COOKIE}=([\\w-]+)`))?.[1];
    if (set) token = set;
    return res;
  };
  return { req, take, get token() { return token; }, id: async () => (await personFor(token)).id };
}
const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) });
const json = async (res: Response | Promise<Response>) => (await res).json();

const ann = browser(), bob = browser();
let annCourse = "", bobCourse = "", annSession = "", bobSession = "";

beforeAll(async () => {
  // A course of each person's own, the way an import leaves it, and a study session in each.
  for (const [who, id] of [[ann, "c_ann"], [bob, "c_bob"]] as const) {
    await seedCourse(id, biology, SLIDE_TEMPLATES_MD);
    await db.update(courses).set({ ownerId: (await who.id()) }).where(eq(courses.id, id));
  }
  [annCourse, bobCourse] = ["c_ann", "c_bob"];
  annSession = (await json(r.sessions.POST(ann.req("POST", { courseId: annCourse })))).id;
  bobSession = (await json(r.sessions.POST(bob.req("POST", { courseId: bobCourse })))).id;
  await Promise.all([warmedUp(annSession), warmedUp(bobSession)]);
});

describe("courses", () => {
  it("are listed only for their owner", async () => {
    const made = await json(r.courses.POST(ann.req("POST", { title: "Ann's new one" })));
    expect((await db.select().from(courses).where(eq(courses.id, made.id)).limit(1))[0]!.ownerId).toBe((await ann.id()));
    expect((await json(r.courses.GET(ann.req()))).map((c: { id: string }) => c.id).sort()).toEqual([annCourse, made.id].sort());
    expect((await json(r.courses.GET(bob.req()))).map((c: { id: string }) => c.id)).toEqual([bobCourse]);
  });

  it("are a 404 for anyone else, also their kit and uploads", async () => {
    expect((await r.course.GET(ann.req(), params({ id: annCourse }))).status).toBe(200);
    expect((await r.course.GET(bob.req(), params({ id: annCourse }))).status).toBe(404);
    expect((await r.pack.GET(ann.req(), params({ id: annCourse }))).status).toBe(200);
    expect((await r.pack.GET(bob.req(), params({ id: annCourse }))).status).toBe(404);
    const upload = bob.req("POST", "x", { "content-length": "1", "content-type": "multipart/form-data; boundary=b" });
    expect((await r.uploads.POST(upload, params({ id: annCourse }))).status).toBe(404);
  });

  it("can't be studied by anyone else", async () => {
    const res = await r.sessions.POST(bob.req("POST", { courseId: annCourse }));
    expect(res.status).toBe(404);
  });
});

describe("study sessions", () => {
  it("are listed only for their owner", async () => {
    expect((await json(r.sessions.GET(new Request(`http://x/?courseId=${annCourse}`, { headers: ann.req().headers })))).map((s: { id: string }) => s.id)).toEqual([annSession]);
    expect(await json(r.sessions.GET(new Request(`http://x/?courseId=${annCourse}`, { headers: bob.req().headers })))).toEqual([]);
  });

  it("are a 404 for anyone else, on every route that takes one", async () => {
    const id = annSession;
    const node = (await db.select().from(nodes).where(eq(nodes.sessionId, id)).limit(1))[0]!;
    const answerId = newId("a");
    await db.insert(answers).values({
      id: answerId, sessionId: id, nodeId: node.id, eventId: "e_x", source: "popover", selection: { kind: "slide", bbox: null, text: "" },
      status: "ready", createdAt: Date.now(),
    });
    const ask: AskEvent = { nodeId: node.id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "Why?", source: "popover" };
    const tries = (b: ReturnType<typeof browser>) => [
      r.tree.GET(b.req(), params({ id })),
      r.refresh.POST(b.req("POST"), params({ id })),
      r.speed.GET(b.req(), params({ id })),
      r.trail.POST(b.req("POST", { events: [], place: null }), params({ id })),
      r.ask.POST(b.req("POST", ask), params({ id })),
      r.lessons.POST(b.req("POST", { nodeId: node.id, targets: [], reason: "opened" }), params({ id })),
      r.pictures.POST(b.req("POST", { nodeId: node.id, html: "<p>x</p>", bbox: [0, 0, 1, 1], strokes: [] }), params({ id })),
      r.promote.POST(b.req("POST"), params({ id: answerId })),
      r.repair.POST(b.req("POST", { reason: "retry", issues: [] }), params({ id: node.id })),
      r.shown.POST(b.req("POST", { ms: 5 }), params({ id: node.id })),
    ];
    const bobs = await Promise.all(tries(bob));
    expect(bobs.map((res) => res.status)).toEqual(bobs.map(() => 404));
    expect((await r.tree.GET(ann.req(), params({ id }))).status).toBe(200);
    expect((await r.speed.GET(ann.req(), params({ id }))).status).toBe(200);
  });
});

describe("settings", () => {
  it("are each person's own, and come with their sessions", async () => {
    await r.prefs.PUT(ann.req("PUT", { teaching: false, off: ["gap"], wishes: "Ann likes drawings." }));
    expect(await json(r.prefs.GET(ann.req()))).toEqual({ teaching: false, off: ["gap"], wishes: "Ann likes drawings." });
    expect(await json(r.prefs.GET(bob.req()))).toEqual({ teaching: true, off: [] });
    expect((await json(r.tree.GET(ann.req(), params({ id: annSession })))).prefs.wishes).toBe("Ann likes drawings.");
    expect((await json(r.tree.GET(bob.req(), params({ id: bobSession })))).prefs.wishes).toBeUndefined();
  });
});

describe("catalog courses", () => {
  it("are one course for everyone, in the collection of those who added or studied it", async () => {
    const shared = "c_vlas";
    await seedCourse(shared, biology, SLIDE_TEMPLATES_MD);
    await db.update(courses).set({ catalog: "vlas" }).where(eq(courses.id, shared));
    expect((await json(r.courses.GET(ann.req()))).some((c: { id: string }) => c.id === shared)).toBe(false);

    const add = await r.catalog.POST(ann.req("POST"), params({ slug: "vlas" }));
    expect(add.status).toBe(201);
    expect(await add.json()).toEqual({ id: shared });
    expect((await r.catalog.POST(ann.req("POST"), params({ slug: "vlas" }))).status).toBe(200);
    expect((await json(r.courses.GET(ann.req()))).some((c: { id: string }) => c.id === shared)).toBe(true);
    expect((await json(r.courses.GET(bob.req()))).some((c: { id: string }) => c.id === shared)).toBe(false);

    // Anyone may open it and study it; studying puts it in their collection, and the sessions stay apart.
    expect((await r.course.GET(bob.req(), params({ id: shared }))).status).toBe(200);
    const bobs = await json(r.sessions.POST(bob.req("POST", { courseId: shared })));
    await warmedUp(bobs.id);
    expect((await json(r.courses.GET(bob.req()))).some((c: { id: string }) => c.id === shared)).toBe(true);
    expect((await db.select().from(courses).where(eq(courses.catalog, "vlas")))).toHaveLength(1);
    expect(await json(r.sessions.GET(new Request(`http://x/?courseId=${shared}`, { headers: ann.req().headers })))).toEqual([]);
    expect((await r.tree.GET(ann.req(), params({ id: bobs.id }))).status).toBe(404);

    // Nobody can add slides to it: it would change it for everyone.
    const upload = ann.req("POST", "x", { "content-length": "1", "content-type": "multipart/form-data; boundary=b" });
    expect((await r.uploads.POST(upload, params({ id: shared }))).status).toBe(403);
  });
});

describe("the account routes", () => {
  it("give a guest, sign up keeping its course, sign out to a new guest, and sign back in", async () => {
    const cy = browser();
    const people = async () => (await db.select({ id: users.id }).from(users)).length;
    const before0 = await people();
    const visitor = await json(r.me.GET(cy.req()));
    expect(visitor).toMatchObject({ guest: true, name: null, email: null, avatar: { preset: null } });
    expect(await json(r.courses.GET(cy.req()))).toEqual([]);
    expect(await people()).toBe(before0); // looking around writes nobody down
    const course = await json(r.courses.POST(cy.req("POST", { title: "Cy's" })));
    expect(await people()).toBe(before0 + 1);
    const me = await json(r.me.GET(cy.req()));
    expect(me).toMatchObject({ guest: true, avatar: visitor.avatar });

    const bad = await r.signup.POST(cy.req("POST", { name: "Cy", email: "not an email", password: "12345678" }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe("That doesn't look like an email address. Check it and try again.");
    expect((await r.signup.POST(cy.req("POST", { name: "Cy", email: "cy@x.io", password: "short" }))).status).toBe(400);

    const before = cy.token;
    const up = cy.take(await r.signup.POST(cy.req("POST", { name: "Cy", email: "cy@x.io", password: "12345678" })));
    expect(up.status).toBe(200);
    expect(up.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Lax$/);
    expect(cy.token).not.toBe(before);
    expect(await up.json()).toEqual({ id: me.id, name: "Cy", email: "cy@x.io", avatar: me.avatar, guest: false });
    expect((await json(r.courses.GET(cy.req()))).map((c: { id: string }) => c.id)).toEqual([course.id]);
    expect((await r.signup.POST(browser().req("POST", { name: "Other", email: "CY@x.io", password: "12345678" }))).status).toBe(409);

    const out = cy.take(await r.signout.POST(cy.req("POST")));
    expect(out.status).toBe(204);
    expect(await json(r.me.GET(cy.req()))).toMatchObject({ guest: true });
    expect(await json(r.courses.GET(cy.req()))).toEqual([]);

    expect((await r.signin.POST(cy.req("POST", { email: "cy@x.io", password: "wrong one" }))).status).toBe(401);
    const back = cy.take(await r.signin.POST(cy.req("POST", { email: "cy@x.io", password: "12345678" })));
    expect(back.status).toBe(200);
    expect((await json(r.courses.GET(cy.req()))).map((c: { id: string }) => c.id)).toEqual([course.id]);
  });

  it("change the name and avatar, and refuse what isn't one", async () => {
    const dee = browser();
    expect(await json(r.me.PATCH(dee.req("PATCH", { name: "Dee", avatar: { color: "#ff7a59", preset: null } })))).toMatchObject({ name: "Dee", avatar: { color: "#ff7a59", preset: null } });
    expect((await r.me.PATCH(dee.req("PATCH", { avatar: { color: "red; background: url(x)", preset: null } }))).status).toBe(400);
    expect((await r.me.PATCH(dee.req("PATCH", { avatar: { color: "#ffffff", preset: "unicorn" } }))).status).toBe(400);
    expect((await r.me.PATCH(dee.req("PATCH", { name: "x".repeat(61) }))).status).toBe(400);
  });

  it("only take requests from this app's own pages", async () => {
    const eve = browser();
    const elsewhere = { "sec-fetch-site": "cross-site" };
    expect((await r.signin.POST(eve.req("POST", { email: "cy@x.io", password: "12345678" }, elsewhere))).status).toBe(403);
    expect((await r.signup.POST(eve.req("POST", { name: "E", email: "e@x.io", password: "12345678" }, elsewhere))).status).toBe(403);
    expect((await r.me.PATCH(eve.req("PATCH", { name: "E" }, elsewhere))).status).toBe(403);
  });

  it("send the cookie to a request without it, and make nobody", async () => {
    const res = await r.me.GET(new Request("http://localhost/x"));
    expect(res.headers.get("set-cookie")).toMatch(new RegExp(`^${COOKIE}=[\\w-]{43}; Path=/`));
    expect(await res.json()).toMatchObject({ guest: true });
  });
});

describe("without a cookie (scripts and tests)", () => {
  it("only the install's own rows, as before accounts", async () => {
    const s = await createSession("c_vlas");
    await warmedUp(s.id);
    expect((await r.tree.GET(new Request("http://x/"), params({ id: s.id }))).status).toBe(200);
    const list = await json(r.courses.GET(new Request("http://x/")));
    expect(list).toEqual([]); // c_vlas is shared, and studying it without a person puts it on nobody's shelf
    expect((await r.course.GET(new Request("http://x/"), params({ id: annCourse }))).status).toBe(404);
  });
});
