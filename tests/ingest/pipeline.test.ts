import { dir, fixture } from "./setup";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePptx } from "../fixtures/make-pptx";

// Stands in for the model. `reply` decides what it says to each call.
let reply: (call: { role: string; user: string }) => string;
const asked: { role: string; user: string; system: string }[] = [];
vi.mock("../../lib/fireworks", () => ({
  callModel: async (call: { role: string; user: string; system: string }) => {
    asked.push(call);
    await new Promise((r) => setTimeout(r, 5));
    return { text: reply(call), record: { status: "ok" } };
  },
}));

const { courses, db, slides } = await import("../../lib/db");
const { STALE_MS } = await import("../../lib/ingest/busy");
const { findAsset, readUpload, saveAsset, saveUpload } = await import("../../lib/ingest/files");
const { createCourse, getCourse, listCourses } = await import("../../lib/ingest/courses");
const { addUploads, ingestFailed, ingestionDone, ingestTurn, isIngesting, resumeIngestion } = await import("../../lib/ingest/pipeline");
const { getPack } = await import("../../lib/ingest/pack");

const good = ({ role, user }: { role: string; user: string }) => JSON.stringify(role === "digest"
  ? { title: "From the model", keyPoints: ["k"], concepts: ["c"], prerequisites: [], likelyConfusions: [], summary: `About ${/Slide (\d+)/.exec(user)![1]}.` }
  : { goal: "Goal.", conceptMap: [{ text: "A", level: 0 }, { text: "B", level: 5 }], misconceptions: [], tone: "Plain." });
const deck = (...titles: string[]) => makePptx(titles.map((t) => ({ items: [{ kind: "title", lines: [t] }, { kind: "body", lines: [`About ${t}`] }] })));
const html = (title: string) => Buffer.from(`<!doctype html><h1>${title}</h1><p>Some words about it.</p>`);
const file = (name: string, data: Buffer) => ({ name, data });

beforeEach(() => { reply = good; asked.length = 0; vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {}); vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("uploading", () => {
  it("answers with slide ids before the slides are read, then finishes in the background", async () => {
    const { id } = await createCourse("Canals");
    const { slideIds, skipped } = await addUploads(id, [file("a.pptx", await deck("One", "Two", "Three")), file("b.html", html("Four"))]);
    expect(skipped).toEqual([]);
    expect(await getCourse(id)).toMatchObject({ ready: false });
    expect((await getCourse(id))!.slides.map((s) => s.id)).toEqual(slideIds);
    await ingestionDone(id);
    const { slides: rows, ready, course } = (await getCourse(id))!;
    expect(ready).toBe(true);
    expect(course.latestPackVersion).toBe(1); // one pack for the whole upload
    expect(rows.map((s) => [s.order, s.title, s.status, s.digest?.summary])).toEqual([[1, "One", "ready", "About 1."], [2, "Two", "ready", "About 2."], [3, "Three", "ready", "About 3."], [4, "Four", "ready", "About 4."]]);
    expect((await getPack(id))!.json.summary.conceptMap).toBe("- A\n  - B");
    expect((await listCourses()).find((c) => c.id === id)).toMatchObject({ slideCount: 4, ready: true });
  }, 60_000);

  it("keeps two uploads sent at the same moment in order and apart, and extends the pack", async () => {
    const { id } = await createCourse("Canals");
    await Promise.all([addUploads(id, [file("a.pptx", await deck("A1", "A2", "A3"))]), addUploads(id, [file("b.pptx", await deck("B1", "B2"))])]);
    await ingestionDone(id);
    expect((await getCourse(id))!.slides.map((s) => s.title)).toEqual(["A1", "A2", "A3", "B1", "B2"]);
    const before = (await getPack(id))!;
    await addUploads(id, [file("c.html", html("Last"))]);
    await ingestionDone(id);
    const after = (await getPack(id))!;
    expect(after.version).toBe(before.version + 1);
    expect(after.markdown.startsWith(before.markdown.slice(0, before.markdown.indexOf("\n## Course summary")))).toBe(true);
    expect((await getPack(id, before.version))!.markdown).toBe(before.markdown);
  }, 60_000);

  it("splits a deck in one HTML file into its slides", async () => {
    const { id } = await createCourse("Tides");
    expect((await addUploads(id, [file("tides.html", fixture("tides-deck.html"))])).slideIds).toHaveLength(4);
    await ingestionDone(id);
    expect((await getCourse(id))!.slides.map((s) => [s.order, s.title, s.status])).toEqual([[1, "Tides follow the moon", "ready"], [2, "Two bulges", "ready"], [3, "Why two?", "ready"], [4, "High water twice a day", "ready"]]);
  }, 60_000);

  it("skips files it can't use and goes on with the rest", async () => {
    const { id } = await createCourse("Canals");
    const r = await addUploads(id, [file("notes.pdf", Buffer.from("%PDF")), file("broken.pptx", Buffer.from("PK nope")), file("fake.html", Buffer.from([0, 1, 2, 3])), file("../../evil/..\\x.html", html("Fine")), file("noending", html("No"))]);
    expect(r.skipped).toEqual(["notes.pdf", "broken.pptx", "fake.html", "noending"]);
    await ingestionDone(id);
    expect((await getCourse(id))!.slides.map((s) => [s.title, s.status])).toEqual([["Fine", "ready"]]);
    // Stored under our own name, inside the course's folder.
    expect((await getCourse(id))!.slides[0].srcPath).toMatch(new RegExp(`^courses/${id}/uploads/sl_[0-9a-z]{12}\\.html#1$`));
    expect(fs.readdirSync(dir).sort()).toEqual(["courses"]);
  }, 60_000);
});

describe("when the model lets us down", () => {
  it("asks once more after a reply it can't use, then falls back to the slide's own words", async () => {
    const { id } = await createCourse("Canals");
    reply = (c) => (c.role === "digest" && /Slide 1\b/.test(c.user) && !/last reply/.test(c.user) ? "{oops" : c.role === "digest" && /Slide 2\b/.test(c.user) ? "{}" : c.role === "course_summary" ? "nope" : good(c));
    await addUploads(id, [file("a.pptx", await deck("One", "Two", "Three"))]);
    await ingestionDone(id);
    const { slides: rows, ready } = (await getCourse(id))!;
    expect(ready).toBe(true);
    expect(rows[0].digest!.summary).toBe("About 1.");
    expect(rows[1].digest).toMatchObject({ title: "Two", keyPoints: ["About Two"], summary: "About Two" });
    expect(asked.filter((a) => a.role === "digest" && /Slide 2\b/.test(a.user))).toHaveLength(2);
    expect((await getPack(id))!.markdown).toContain("- Two (2)");
  }, 60_000);

  it("gives every slide the same instructions, so they can be cached", () => {
    expect(new Set(asked.filter((a) => a.role === "digest").map((a) => a.system)).size).toBeLessThanOrEqual(1);
  });
});

describe("after a restart", () => {
  /** The server stopped a while ago: nobody has said since that they are busy with a course (lib/ingest/busy.ts). Another one looks. */
  const restart = async () => {
    await db.update(courses).set({ busyAt: Date.now() - STALE_MS - 1 });
    (globalThis as unknown as { __learneaseIngest: { resumedAt: number } }).__learneaseIngest.resumedAt = 0;
    await resumeIngestion();
  };
  const stuck = async (status: "pending" | "extracting" | "digesting", set: Partial<typeof slides.$inferInsert> = {}) => {
    const { id } = await createCourse("Stopped");
    const src = await saveUpload(id, "sl_stuck0000000", "pptx", await deck("One", "Two"));
    for (const n of [1, 2]) await db.insert(slides).values({ id: `sl_${id.slice(2)}${n}`, courseId: id, order: n, sourceKind: "pptx", srcPath: `${src}#${n}`, status: n === 1 ? status : "pending", ...(n === 1 ? set : {}) });
    return id;
  };

  it("picks up slides that were being read", async () => {
    const id = await stuck("extracting");
    await restart();
    await ingestionDone(id);
    expect((await getCourse(id))!).toMatchObject({ ready: true, slides: [{ title: "One", status: "ready", error: null }, { title: "Two", status: "ready", error: null }] });
  }, 60_000);

  it("gives up on a slide that was being read both times, and goes on with the others", async () => {
    const id = await stuck("extracting", { error: "picked up again after a restart" });
    await restart();
    await ingestionDone(id);
    expect((await getCourse(id))!.slides.map((s) => s.status)).toEqual(["failed", "ready"]);
    expect((await getCourse(id))!.ready).toBe(true);
  }, 60_000);

  it("marks slides failed when their file is gone", async () => {
    const id = await stuck("extracting");
    fs.rmSync(path.join(dir, "courses", id, "uploads"), { recursive: true });
    await restart();
    await ingestionDone(id);
    expect((await getCourse(id))!.slides.map((s) => s.status)).toEqual(["failed", "failed"]);
    expect((await getCourse(id))!.ready).toBe(false);
  }, 60_000);

  it("writes the pack when only that was missing", async () => {
    const { id } = await createCourse("Nearly");
    await db.insert(slides).values({ id: "sl_nearly000001", courseId: id, order: 1, sourceKind: "html", srcPath: "x#1", status: "ready", title: "T", text: "T", digest: { title: "T", keyPoints: [], concepts: [], prerequisites: [], likelyConfusions: [], summary: "S" } });
    await restart();
    await ingestionDone(id);
    expect((await getPack(id))!.json.records).toHaveLength(1);
  });
});

describe("its run", () => {
  /** A course with a deck of `n` slides stored and its rows made, and no run started yet. */
  const waiting = async (n: number) => {
    const { id } = await createCourse("Long");
    const titles = Array.from({ length: n }, (_, i) => `S${i + 1}`);
    const src = await saveUpload(id, "sl_long00000000", "pptx", await deck(...titles));
    for (const [i] of titles.entries()) await db.insert(slides).values({ id: `sl_${id.slice(2)}${String(i).padStart(2, "0")}`, courseId: id, order: i + 1, sourceKind: "pptx", srcPath: `${src}#${i + 1}` });
    return id;
  };

  it("reads a long deck a few slides a step, then writes the pack and lets go of the course", async () => {
    const id = await waiting(12);
    expect(await ingestTurn(id, "h1")).toBe("more");
    expect((await getCourse(id))!.slides.map((s) => s.status)).toEqual([...Array(10).fill("ready"), "pending", "pending"]);
    expect(await isIngesting(id)).toBe(true);
    expect(await getPack(id)).toBeNull();
    // Another run can't take the course while this one holds it.
    expect(await ingestTurn(id, "h2")).toBe("lost");
    expect(await ingestTurn(id, "h1")).toBe("done");
    expect(await isIngesting(id)).toBe(false);
    expect((await getCourse(id))!).toMatchObject({ ready: true, course: { latestPackVersion: 1 } });
    expect((await getPack(id))!.json.records).toHaveLength(12);
  }, 60_000);

  it("that broke down for good leaves the slides it hadn't read failed, and the course free", async () => {
    const id = await waiting(2);
    await ingestFailed(id, "h1", "the database was gone");
    expect((await getCourse(id))!.slides.map((s) => [s.status, s.error])).toEqual([["failed", "the import stopped: the database was gone"], ["failed", "the import stopped: the database was gone"]]);
    expect(await isIngesting(id)).toBe(false);
  });
});

describe("paths", () => {
  it("serves only names we made ourselves", async () => {
    const url = (await saveAsset("c_paths0", Buffer.from("x"), "image/png"))!;
    const name = url.split("/").pop()!;
    expect(await findAsset("c_paths0", name)).toMatchObject({ contentType: "image/png", size: 1 });
    for (const bad of ["../uploads/a.html", "..%2f..%2flearnease.db", "learnease.db", `${name}/..`, `./${name}`, name.toUpperCase(), `${name}\0.png`, "", "a".repeat(24) + ".html"]) expect(await findAsset("c_paths0", bad), bad).toBeNull();
    for (const bad of ["..", "../c_paths0", "c_paths0/..", "", "C_PATHS0"]) expect(await findAsset(bad, name), bad).toBeNull();
    expect(await saveAsset("c_paths0", Buffer.from("x"), "text/html")).toBeNull();
  });
  it("refuses to read or write outside the course's folder", async () => {
    await expect(readUpload("../../etc/passwd")).rejects.toThrow();
    await expect(readUpload("learnease.db")).rejects.toThrow();
    await expect(saveUpload("../x", "sl_abcdefgh", "html", Buffer.from(""))).rejects.toThrow();
    await expect(saveUpload("c_abcdefgh", "../../x", "html", Buffer.from(""))).rejects.toThrow();
  });
});

describe("the routes", () => {
  it("serves an asset so that an SVG can't run anything as us", async () => {
    const { GET } = await import("../../app/api/assets/[courseId]/[file]/route");
    const name = (await saveAsset("c_routes", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), "image/svg+xml"))!.split("/").pop()!;
    const res = await GET(new Request("http://x/"), { params: Promise.resolve({ courseId: "c_routes", file: name }) });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<svg");
    expect(Object.fromEntries(res.headers)).toMatchObject({ "content-type": "image/svg+xml", "access-control-allow-origin": "*", "x-content-type-options": "nosniff", "content-security-policy": expect.stringContaining("sandbox; default-src 'none'") });
    expect((await GET(new Request("http://x/"), { params: Promise.resolve({ courseId: "c_routes", file: "../../learnease.db" }) })).status).toBe(404);
  });

  it("takes uploads from this app only, and needs a course and a file", async () => {
    const { POST } = await import("../../app/api/courses/[id]/uploads/route");
    const { id } = await createCourse("Routes");
    const send = (course: string, files: [string, Buffer][], headers: Record<string, string> = {}) => {
      const body = new FormData();
      for (const [name, data] of files) body.append("files", new File([new Uint8Array(data)], name));
      return POST(new Request("http://x/", { method: "POST", body, headers: { "content-length": "1000", ...headers } }), { params: Promise.resolve({ id: course }) });
    };
    expect((await send("c_nothere", [["a.html", html("A")]])).status).toBe(404);
    expect((await send(id, [])).status).toBe(400);
    expect((await send(id, [["a.html", html("A")]], { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await send(id, [["a.html", html("A")]], { "content-length": "999999999999" })).status).toBe(413);
    expect((await send(id, [["a.txt", html("A")]])).status).toBe(415);
    const ok = await send(id, [["a.html", html("A")]], { "sec-fetch-site": "same-origin" });
    expect(ok.status).toBe(202);
    expect(await ok.json()).toMatchObject({ slideIds: [expect.stringMatching(/^sl_/)], skipped: [] });
    await ingestionDone(id);
  }, 60_000);

  it("lists, creates and finds courses", async () => {
    const { GET, POST } = await import("../../app/api/courses/route");
    const post = (body: string) => POST(new Request("http://x/", { method: "POST", body }));
    expect((await post("{")).status).toBe(400);
    expect((await post(JSON.stringify({ title: "  " }))).status).toBe(400);
    const made = await (await post(JSON.stringify({ title: " New one " }))).json();
    expect(made).toMatchObject({ title: "New one", latestPackVersion: 0 });
    expect((await (await GET(new Request("http://x/"))).json()).some((c: { id: string }) => c.id === made.id)).toBe(true);
    const one = await import("../../app/api/courses/[id]/route");
    expect((await one.GET(new Request("http://x/"), { params: Promise.resolve({ id: "c_none" }) })).status).toBe(404);
    expect((await db.select().from(courses).where(eq(courses.id, made.id)).limit(1))[0]).toBeTruthy();
  });
});
