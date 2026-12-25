// Files the browser sends straight to storage (the bucket on Vercel): the sign route, and the uploads route taking their
// paths. Here on disk, where the sign route says "send a form"; the flow against the real bucket is checked by hand with a
// second dev server (STORAGE=supabase), see the commit.
import { dir } from "../ingest/setup";
import fs from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/fireworks", () => ({
  callModel: async (call: { role: string; user: string }) => ({
    text: JSON.stringify(call.role === "digest"
      ? { title: "T", keyPoints: ["k"], concepts: ["c"], prerequisites: [], likelyConfusions: [], summary: "S." }
      : { goal: "G.", conceptMap: [{ text: "A", level: 0 }], misconceptions: [], tone: "Plain." }),
    record: { status: "ok" },
  }),
}));

const { createCourse, getCourse } = await import("../../lib/ingest/courses");
const { ingestionDone } = await import("../../lib/ingest/pipeline");
const { stagedKey, isStaged } = await import("../../lib/ingest/files");
const { storage } = await import("../../lib/storage");
const { copy } = await import("../../lib/copy");
const sign = (await import("../../app/api/courses/[id]/uploads/sign/route")).POST;
const uploads = (await import("../../app/api/courses/[id]/uploads/route")).POST;

const html = (t: string) => Buffer.from(`<!doctype html><h1>${t}</h1><p>Some words about it.</p>`);
const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://x/", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const at = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {}); });

describe("asking where to put the files", () => {
  it("says to send a form when files are kept on this server's disk, after the upload's own checks", async () => {
    const { id } = await createCourse("Signed");
    const files = [{ name: "a.pptx", size: 10 }];
    expect((await sign(json({ files }), at("c_nothere"))).status).toBe(404);
    expect((await sign(json({ files }, { "sec-fetch-site": "cross-site" }), at(id))).status).toBe(403);
    expect((await sign(json({ files: [] }), at(id))).status).toBe(400);
    expect((await sign(json({ files: Array.from({ length: 51 }, () => files[0]) }), at(id))).status).toBe(413);
    const res = await sign(json({ files }), at(id));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ uploads: null, skipped: [] });
  });

  it("names a fresh place for each file, in its course's incoming folder, that only that course takes", () => {
    const a = stagedKey("c_signed0001", "pptx");
    expect(a).toMatch(/^courses\/c_signed0001\/incoming\/[0-9a-v]{16}\.pptx$/);
    expect(stagedKey("c_signed0001", "pptx")).not.toBe(a);
    expect(isStaged("c_signed0001", a)).toBe(true);
    expect(isStaged("c_other00001", a)).toBe(false);
    for (const bad of ["courses/c_signed0001/uploads/sl_abcdefgh.pptx", "courses/c_signed0001/incoming/../uploads/x.pptx", `${a}.json`, a.replace(".pptx", ".pdf")])
      expect(isStaged("c_signed0001", bad), bad).toBe(false);
  });
});

describe("taking files that are already in storage", () => {
  it("makes their slides, moves them to the course's uploads, and leaves nothing behind", async () => {
    const { id } = await createCourse("Staged");
    const [a, b] = [stagedKey(id, "html"), stagedKey(id, "html")];
    await storage().put(a, html("First"));
    await storage().put(b, html("Second"));
    const res = await uploads(json({ staged: [{ name: "1.html", path: a }, { name: "2.htm", path: b }] }, { "sec-fetch-site": "same-origin" }), at(id));
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body).toMatchObject({ slideIds: [expect.stringMatching(/^sl_/), expect.stringMatching(/^sl_/)], skipped: [] });
    await ingestionDone(id);
    const course = (await getCourse(id))!;
    expect(course.slides.map((s) => [s.title, s.status])).toEqual([["First", "ready"], ["Second", "ready"]]);
    expect(course.slides[0].srcPath).toMatch(new RegExp(`^courses/${id}/uploads/sl_[0-9a-z]+\\.html#1$`));
    expect(await storage().list(`courses/${id}/incoming`)).toEqual([]);
  }, 60_000);

  it("skips what isn't one of this course's places, what isn't there, and a name whose kind isn't the place's", async () => {
    const { id } = await createCourse("Picky");
    const other = (await createCourse("Other")).id;
    const theirs = stagedKey(other, "html");
    await storage().put(theirs, html("Theirs"));
    const asPptx = stagedKey(id, "html");
    await storage().put(asPptx, html("Named wrong"));
    const res = await uploads(json({ staged: [
      { name: "theirs.html", path: theirs },
      { name: "gone.html", path: stagedKey(id, "html") },
      { name: "wrong.pptx", path: asPptx },
      { name: "up.html", path: "../learnease.db" },
    ] }), at(id));
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({ slideIds: [], skipped: ["theirs.html", "gone.html", "wrong.pptx", "up.html"] });
    // Another course's file is left alone; this course's is removed.
    expect(await storage().get(theirs)).not.toBeNull();
    expect(await storage().get(asPptx)).toBeNull();
    expect((await uploads(json({ staged: [] }), at(id))).status).toBe(400);
    expect((await uploads(json({ staged: [{ name: "a.html", path: theirs }] }), at("c_nothere"))).status).toBe(404);
  });
});

describe("a document to make a course from", () => {
  it("is checked before it's sent, then read from storage into a course and removed there", async () => {
    const { makePdf, TIDES } = await import("../fixtures/make-pdf");
    const { stagedDocumentKey } = await import("../../lib/ingest/files");
    const signPdf = (await import("../../app/api/maps/document/sign/route")).POST;
    const fromPdf = (await import("../../app/api/maps/document/route")).POST;
    expect(await (await signPdf(json({ name: "tides.pdf", size: 1000 }))).json()).toEqual({ upload: null });
    for (const name of ["tides.docx", "Tides.MD", "tides.txt", "saved.html"]) expect(await (await signPdf(json({ name, size: 1000 }))).json(), name).toEqual({ upload: null });
    for (const name of ["tides.pptx", "tides.png", "pdf"]) expect((await signPdf(json({ name, size: 1000 }))).status, name).toBe(415);
    expect((await signPdf(json({ name: "big.pdf", size: 51 * 1024 * 1024 }))).status).toBe(413);
    // An empty file: they did choose one, so they aren't asked to choose one.
    const nothing = await signPdf(json({ name: "tides.pdf", size: 0 }));
    expect([nothing.status, (await nothing.json()).error]).toEqual([422, copy.documents.notTeachable]);
    expect((await signPdf(json({ name: "tides.pdf", size: 1000 }, { "sec-fetch-site": "cross-site" }))).status).toBe(403);

    const path = stagedDocumentKey("install"); // a visitor without a cookie asks as the install
    await storage().put(path, makePdf(TIDES));
    const res = await fromPdf(json({ staged: { path, name: "week-4 tides.pdf" } }));
    expect(res.status).toBe(201);
    expect((await res.json()).courseId).toMatch(/^c_/);
    expect(await storage().get(path)).toBeNull();
    // One that can't be read is refused with the reason, and doesn't stay in storage either. Nor does one from hours ago that nobody
    // read, because the page was closed after it was sent. One that has just arrived is another tab's.
    const [bad, left, other] = [stagedDocumentKey("install"), stagedDocumentKey("install"), stagedDocumentKey("install")];
    await storage().put(bad, Buffer.from("%PDF-1.7 and then nothing of a PDF"));
    for (const key of [left, other]) await storage().put(key, makePdf(TIDES));
    const hoursAgo = new Date(Date.now() - 3 * 3600_000);
    fs.utimesSync(join(dir, left), hoursAgo, hoursAgo);
    const no = await fromPdf(json({ staged: { path: bad, name: "x.pdf" } }));
    expect([no.status, (await no.json()).error]).toEqual([415, copy.documents.broken]);
    expect([await storage().get(bad), await storage().get(left)]).toEqual([null, null]);
    expect(await storage().get(other)).not.toBeNull();
    // Someone else's, one that isn't there, and one that isn't a place we made.
    const theirs = stagedDocumentKey("v_someone0000");
    await storage().put(theirs, makePdf(TIDES));
    expect((await fromPdf(json({ staged: { path: theirs, name: "x.pdf" } }))).status).toBe(400);
    expect(await storage().get(theirs)).not.toBeNull();
    expect((await fromPdf(json({ staged: { path: stagedDocumentKey("install"), name: "x.pdf" } }))).status).toBe(400);
    expect((await fromPdf(json({ staged: { path: "learnease.db", name: "x.pdf" } }))).status).toBe(400);
  }, 60_000);
});
