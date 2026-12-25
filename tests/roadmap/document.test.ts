import { dir } from "./setup";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeDocx, p, styled } from "../fixtures/make-docx";
import { makePdf, TIDES } from "../fixtures/make-pdf";
import type { DocumentArticle } from "../../lib/roadmap/source";

// Stands in for the model. Wikipedia must never be asked for a course of the student's own material. The import is the
// real one, and so is the render of the slide that shows a picture.
process.env.LEARNEASE_MAPS_PER_DAY = "100";
const briefReply = { teachable: true, title: "How the tides work", audience: "adults new to the topic", language: "en" };
const section = (title: string, template = "concept_bullets") => ({ title, point: `About ${title}.`, template });
const planReply = {
  units: [{ title: "Two bulges", about: "You can explain why there are two tides a day.", sections: [section("The Moon pulls hardest on the near side"), section("Why the far side bulges too", "concept_diagram")] },
    { title: "Big and small tides", about: "You can tell spring tides from neap tides.", sections: [section("When the Sun and Moon line up"), section("When they pull at right angles")] }],
  used: [1],
};
const calls: { role: string; nodeKey?: string; system: string; user: string }[] = [];
let slideReply = "";
vi.mock("../../lib/model", () => ({
  callModel: async (o: { role: string; nodeKey?: string; system: string; user: string }) => {
    calls.push(o);
    const text = o.role === "map_plan" ? JSON.stringify(o.nodeKey === "brief" ? briefReply : planReply)
      : o.role === "map_slide" || o.role === "repair" ? slideReply
      : o.role === "digest" ? JSON.stringify({ title: "From the model", keyPoints: ["k"], concepts: ["c"], prerequisites: [], likelyConfusions: [], summary: "About it." })
      : JSON.stringify({ goal: "Goal.", conceptMap: [{ text: "A", level: 0 }], misconceptions: [], tone: "Plain." });
    return { text, record: { status: "ok" } };
  },
}));
vi.mock("../../lib/roadmap/material", () => ({ findMaterial: async () => { throw new Error("Wikipedia was asked"); } }));
const made: string[] = [];
vi.mock("../../lib/roadmap/slides", async (real) => ({
  ...(await real<typeof import("../../lib/roadmap/slides")>()),
  makeUnitSlides: async (_b: unknown, _ctx: unknown, unit: { sections: { title: string }[] }) => {
    made.push(...unit.sections.map((s) => s.title));
    return unit.sections.map((s) => Buffer.from(`<!doctype html><section data-slide><h1>${s.title}</h1><p>Some words about ${s.title}.</p></section>`));
  },
}));

const { db, maps, courses, passages } = await import("../../lib/db");
const { storage } = await import("../../lib/storage");
const { eraseCourse } = await import("../../lib/account/erase");
const { WORDS } = await import("../../app/privacy/words");
const { copy } = await import("../../lib/copy");
const { findAsset } = await import("../../lib/ingest/files");
const { readPdf } = await import("../../lib/ingest/pdf");
const doc = await import("../../lib/roadmap/document");
const { documentOf } = await import("../../lib/roadmap/source");
const { pictureIssues, showPictures, keepPictures } = await import("../../lib/roadmap/pictures");
const { slideSystem } = await import("../../lib/prompts/maps");
const { DOC_PLAN_SYSTEM } = await import("../../lib/prompts/documents");
const { mapDone, resumeMaps } = await import("../../lib/roadmap/pipeline");
const { STALE_MS } = await import("../../lib/ingest/busy");
const { readMap } = await import("../../lib/roadmap/store");
const { ingestionDone } = await import("../../lib/ingest/pipeline");
const { withBrowser } = await import("../../lib/ingest/browser");
const { makeSlide } = await import("../../lib/roadmap/slides");
const route = await import("../../app/api/maps/document/route");

const finished = async (courseId: string) => { await mapDone(courseId); await ingestionDone(courseId); };
/** The server stopped a while ago: nobody has said since that they are busy with a course (lib/ingest/busy.ts). Another one looks. */
const restart = async () => {
  await db.update(courses).set({ busyAt: Date.now() - STALE_MS - 1 });
  for (const key of ["__learneaseMaps", "__learneaseIngest"]) (globalThis as unknown as Record<string, { resumedAt: number }>)[key].resumedAt = 0;
  await resumeMaps();
};
const post = (body: BodyInit, json = false) => route.POST(new Request("http://localhost/api/maps/document", { method: "POST", body, ...(json && { headers: { "content-type": "application/json" } }) }));
const pdfForm = (bytes: Buffer, name = "week-4 tides.pdf", title?: string) => {
  const form = new FormData();
  form.append("file", new File([new Uint8Array(bytes)], name, { type: "application/pdf" }));
  if (title) form.append("title", title);
  return form;
};
const mapRow = async (courseId: string) => (await db.select().from(maps).where(eq(maps.courseId, courseId)))[0];
const courseRow = async (courseId: string) => (await db.select().from(courses).where(eq(courses.id, courseId)))[0];

const NOTES = `Why we have seasons

The Earth's axis is tilted by about 23.5 degrees. As the Earth goes round the Sun, first one half and then the other leans towards the Sun.

The half that leans towards the Sun gets its light more directly and for more hours a day, so it has summer. The other half has winter.`;

beforeEach(() => {
  vi.stubEnv("LEARNEASE_BUDGET", "person.day=100 address.hour=100 address.day=100 app.hour=100 app.day=100"); // one person makes them all
  calls.length = 0;
  made.length = 0;
  slideReply = "";
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

describe("the material", () => {
  it("cleans pasted text and keeps all of it when it fits", () => {
    expect(doc.cleanText("A\r\nB\u0000\u200b  \n\n\n\nC\u00a0D  ")).toBe("A\nB\n\nC D");
    const a = doc.textArticle(NOTES, "Seasons");
    // Its first line is its name, which the prompts say already.
    const body = doc.cleanText(NOTES).split("\n\n").slice(1).join("\n\n");
    expect(a).toMatchObject({ title: "Seasons", url: "", text: body, document: { kind: "text", form: "text", pages: null, pictures: [], chars: body.length } });
    expect(a.document.kept).toBe(a.document.chars);
  });

  it("writes a PDF with its pages, headings and pictures by number, and leaves out a picture that couldn't be saved", async () => {
    const pdf = await readPdf(makePdf(TIDES));
    const a = doc.pdfArticle(pdf, pdf.title!, ["/api/assets/c_aaaaaaaa/a.webp", null]);
    expect(a.document).toMatchObject({ kind: "pdf", pages: 2, read: 2, pictures: [{ n: 1, url: "/api/assets/c_aaaaaaaa/a.webp", page: 1, width: 480, height: 320, caption: expect.stringMatching(/^Figure 1/) }] });
    expect(a.text.split("\n\n").map((p) => p.slice(0, 40))).toEqual([
      "[Page 1]", "These notes explain why the sea rises an", "## 1 The pull of the Moon", "The Moon pulls on the whole Earth, but i",
      "[Picture 1, page 1: Figure 1: The two bu", "### 1.1 Why the times move", "The Moon goes round the Earth in the sam",
      "[Page 2]", "## 2 Spring and neap tides", "The Sun pulls on the oceans too, with a ", "When the Sun and the Moon pull at right ", "### 2.1 A worked case", "Say a harbour has a range of 4 metres at",
    ]);
  });
});

describe("the prompts", () => {
  const units = [{ n: 1, title: "Two bulges", about: "About.", sections: [{ title: "S", point: "P", template: "concept_bullets" as const }] }];
  const brief = { ...briefReply, searches: [] };

  it("tells the slide writer the facts and pictures come from the student's PDF, with its pages for the source line", async () => {
    const pdf = await readPdf(makePdf(TIDES));
    const withPictures = slideSystem({ brief, units, articles: [doc.pdfArticle(pdf, "How the tides work", ["/api/assets/c_aaaaaaaa/a.webp", "/api/assets/c_aaaaaaaa/b.webp"])] });
    expect(withPictures).toContain("The student brought their own material, a PDF, to learn from");
    expect(withPictures).toContain("Source: “How the tides work”, p. 4");
    expect(withPictures).toContain('<img data-picture="2" alt="what it shows">');
    expect(withPictures).toContain("# The material\n\n## How the tides work\n\n[Page 1]");
    expect(withPictures).not.toContain("Wikipedia");
    const text = slideSystem({ brief, units, articles: [doc.textArticle(NOTES, "Seasons")] });
    expect(text).toContain("Leave the source line out");
    expect(text).not.toContain("data-picture");
    expect(text).toContain("or image files.\n");
  });

  it("sizes the course from the material's length, so a short text isn't spread over many days", async () => {
    const { unitsFor } = await import("../../lib/roadmap/plan");
    const { docPlanUser } = await import("../../lib/prompts/documents");
    expect([800, 12_000, 30_000, 200_000].map(unitsFor)).toEqual([2, 2, 6, 8]);
    expect(docPlanUser(brief, doc.textArticle(NOTES, "Seasons"), 2)).toMatch(/"material": "a text they pasted, \d{3} characters",\n "units": 2,/);
  });

  it("calls what they brought by its name, in every prompt", async () => {
    const { docBriefUser, docPlanUser, docSlideWords } = await import("../../lib/prompts/documents");
    const { readText } = await import("../../lib/ingest/text");
    const read = readText(NOTES);
    const names = ([["docx", "a Word document"], ["markdown", "a Markdown file"], ["web", "a web page"], ["text", "a text file"]] as const).map(([form, name]) => {
      const a = doc.documentArticle(read, "Seasons", [], { form, asFile: true });
      expect(docBriefUser(a)).toContain(`The student brought ${name}, named "Seasons".`);
      expect(docPlanUser(brief, a, 2)).toContain(`"material": "${name}, `);
      expect(docSlideWords(a).intro).toContain(`their own material, ${name}, to learn from`);
      return docSlideWords(a).source.includes("“Seasons”");
    });
    expect(names).toEqual([false, false, true, false]); // a web page isn't their own text, so its slides name it
    const old = doc.textArticle(NOTES, "Seasons");
    delete old.document.form;
    expect(docBriefUser(old)).toContain("a text they pasted, named"); // a map from before Dec 25
  });

  it("asks the planner for the pages behind each point, in the form the unit's text is found by", async () => {
    const { DOC_PLAN_SYSTEM } = await import("../../lib/prompts/documents");
    const { pagesNamed } = await import("../../lib/passages/unit");
    const asked = /the point ends with the pages it comes from, such as "(.+?)" or "(.+?)"/.exec(DOC_PLAN_SYSTEM)!;
    expect([pagesNamed(asked[1]), pagesNamed(asked[2])]).toEqual([[4], [12, 13, 14]]);
  });

  it("knows a map of a topic from one of the student's material", () => {
    expect(documentOf([{ title: "Tide", url: "https://w", text: "…" }])).toBeNull();
    expect(documentOf([doc.textArticle(NOTES, "Seasons")])?.document.kind).toBe("text");
    expect(documentOf(null)).toBeNull();
  });
});

describe("the material's pictures on a slide", () => {
  const pictures = [{ n: 1, url: "", width: 480, height: 320, page: 1, caption: "" }, { n: 2, url: "", width: 400, height: 260, page: 2, caption: "" }];

  it("says what is wrong with the pictures a slide asks for", () => {
    expect(pictureIssues('<figure><img data-picture="2" alt="x"></figure>', pictures)).toEqual([]);
    expect(pictureIssues("<p>No pictures.</p>", [])).toEqual([]);
    expect(pictureIssues('<img data-picture="5" alt="x">', pictures).map((i) => i.message)).toEqual(["Picture 5 isn't one of the material's pictures. The material's pictures are numbered 1 to 2."]);
    expect(pictureIssues('<img alt="x">', []).map((i) => i.message)[0]).toMatch(/has no pictures, so draw instead/);
    expect(pictureIssues('<img data-picture="1"><img data-picture="2">', pictures).map((i) => i.message)).toEqual(["The slide shows more than one picture. Keep the one that shows its idea best."]);
  });

  it("puts a picture in as a data: URL for the render, and back by its address for the slide that is kept", async () => {
    const { saveAsset } = await import("../../lib/ingest/files");
    const pdf = await readPdf(makePdf(TIDES));
    const url = (await saveAsset("c_pictures01", pdf.pictures[0].webp, "image/webp"))!;
    const own = [{ ...pictures[0], url }];
    const shown = await showPictures('<figure><img alt="Two bulges" data-picture="1" src="x.png"></figure>', own);
    expect(shown).toMatch(/^<figure><img src="data:image\/webp;base64,[A-Za-z0-9+/=]{100,}" width="480" height="320" alt="Two bulges" data-picture="1"><\/figure>$/);
    expect(keepPictures(shown, own)).toBe(`<figure><img src="${url}" width="480" height="320" alt="Two bulges" data-picture="1"></figure>`);
    expect(await showPictures('<img data-picture="9">', own)).toBe('<img data-picture="9">');
  });
});

describe("a course from pasted text", () => {
  it("makes the course at once, reads its brief and plan from the text, never Wikipedia, and makes unit 1 through the import", async () => {
    const res = await post(JSON.stringify({ text: NOTES, title: "Seasons, week 2" }), true);
    expect(res.status).toBe(201);
    const { courseId } = await res.json();
    expect(documentOf((await mapRow(courseId)).material)).toMatchObject({ title: "Seasons, week 2", document: { kind: "text", named: true } });
    await finished(courseId);
    const map = await readMap(courseId);
    expect(map).toMatchObject({ status: "ready", topic: "Seasons, week 2", from: "text", sources: [{ title: "Seasons, week 2", url: "" }] });
    expect(map!.units.map((u) => [u.n, u.status, u.slideIds.length])).toEqual([[1, "ready", 2], [2, "planned", 0]]);
    // The name they gave stays; the brief's title is for the prompts.
    expect((await courseRow(courseId)).title).toBe("Seasons, week 2");
    const brief = calls.find((c) => c.nodeKey === "brief")!;
    expect(brief.user).toContain("The student brought a text they pasted");
    expect(brief.user).toContain("tilted by about 23.5 degrees");
    const plan = calls.find((c) => c.nodeKey === "plan")!;
    expect(plan.system.startsWith(DOC_PLAN_SYSTEM)).toBe(true);
    expect(plan.user).toContain("tilted by about 23.5 degrees");
    expect(plan.user).toContain('"units": 2');
    expect(made).toEqual(["The Moon pulls hardest on the near side", "Why the far side bulges too"]);
  }, 60_000);

  it("takes the brief's title when no name was given", async () => {
    const { courseId } = await (await post(JSON.stringify({ text: NOTES }), true)).json();
    expect(documentOf((await mapRow(courseId)).material)).toMatchObject({ title: "Why we have seasons", document: { named: false } });
    await finished(courseId);
    expect((await courseRow(courseId)).title).toBe("How the tides work");
  }, 60_000);

  it("refuses too little or too much text, with words the student can read", async () => {
    expect(await (await post(JSON.stringify({ text: "photosynthesis" }), true)).json()).toEqual({ error: copy.documents.tooShort(doc.TEXT_LIMITS.min) });
    const long = await post(JSON.stringify({ text: "word ".repeat(13_000) }), true);
    expect(long.status).toBe(413);
    expect(await (await post(JSON.stringify({}), true)).json()).toEqual({ error: copy.documents.empty });
  });
});

describe("a course from a PDF", () => {
  it("reads the PDF before it answers, keeps its pictures with the course's files, and plans it like any map", async () => {
    const res = await post(pdfForm(makePdf(TIDES)));
    expect(res.status).toBe(201);
    const { courseId } = await res.json();
    const a = documentOf((await mapRow(courseId)).material)!;
    expect(a).toMatchObject({ title: "How the tides work", document: { kind: "pdf", pages: 2, named: false } });
    expect(a.text).toContain("[Picture 1, page 1: Figure 1:");
    expect(a.document.pictures.map((p) => p.url)).toEqual([expect.stringMatching(new RegExp(`^/api/assets/${courseId}/[0-9a-f]{24}\\.webp$`)), expect.anything()]);
    for (const p of a.document.pictures) expect(await findAsset(courseId, p.url.split("/").pop()!)).not.toBeNull();
    expect((await courseRow(courseId)).title).toBe("How the tides work");
    expect([a.document.look ?? [], a.document.file]).toEqual([[], undefined]); // every page was read, so the PDF itself isn't kept
    await finished(courseId);
    expect(await readMap(courseId)).toMatchObject({ status: "ready", topic: "week-4 tides.pdf", from: "pdf", reading: { words: "We read all 2 pages." }, units: [{ status: "ready" }, { status: "planned" }] });
    expect(calls.find((c) => c.nodeKey === "brief")!.user).toContain("The student brought a PDF of 2 pages");
    // The same course as it was kept before Dec 25: a long PDF was cut then, and nothing about its pages was written down.
    const before: DocumentArticle = { ...a, document: { ...a.document, courseId: undefined } };
    await db.update(maps).set({ material: [before] }).where(eq(maps.courseId, courseId));
    const old = (await readMap(courseId))!;
    expect([old.from, old.status, old.reading]).toEqual(["pdf", "ready", undefined]);
  }, 60_000);

  it("takes a PDF that is only pictures of pages: they are read before the plan", async () => {
    const res = await post(pdfForm(makePdf({ pages: [[{ kind: "scan" }], [{ kind: "scan" }]] }), "scan.pdf"));
    expect(res.status).toBe(201);
    const { courseId } = await res.json();
    expect(documentOf((await mapRow(courseId)).material)!.document).toMatchObject({ form: "pdf", pages: 2, look: [{ page: 1, bare: true }, { page: 2, bare: true }] });
    // Nobody has looked at them yet, so the course's page doesn't say yet what was read.
    expect((await readMap(courseId))!.reading).toBeUndefined();
    await finished(courseId);
    expect((await readMap(courseId))!.reading).toEqual({ pages: 2, words: "We read all 2 pages.", notes: [{ kind: "read", pages: [1, 2], words: "Pages 1–2 are pictures. We read what is on them." }] });
    // The page on what we keep says that such a PDF is kept with the course, and goes when the course is deleted.
    const { file } = documentOf((await mapRow(courseId)).material)!.document;
    expect(await storage().get(file!)).not.toBeNull();
    expect(WORDS.kept.items.map(([, says]) => says).join(" ")).toContain("we keep the PDF itself with the course too, and it's deleted when you delete the course");
    await db.update(courses).set({ busyAt: null }).where(eq(courses.id, courseId));
    expect(await eraseCourse(courseId, (await courseRow(courseId)).ownerId)).toBe("gone");
    expect(await storage().get(file!)).toBeNull();
    expect(await db.select().from(passages).where(eq(passages.courseId, courseId))).toEqual([]);
  }, 60_000);

  it("after a restart, reads its brief from the material again, not from Wikipedia", async () => {
    const courseId = await doc.createDocumentMap({ owner: "v_test0000000000z", title: "Seasons", named: true, topic: "Seasons", article: () => doc.textArticle(NOTES, "Seasons") });
    await restart();
    await finished(courseId);
    expect(calls.find((c) => c.nodeKey === "brief")!.user).toContain("tilted by about 23.5 degrees");
    expect((await readMap(courseId))!.status).toBe("ready");
  }, 60_000);
});

describe("any other material, through the same route", () => {
  const words = "The Moon pulls the water on the near side harder than the Earth under it, and so there are two tides a day. ".repeat(3);
  const send = (name: string, data: Uint8Array | string, title?: string) => {
    const form = new FormData();
    form.append("file", new File([typeof data === "string" ? data : new Uint8Array(data)], name));
    if (title) form.append("title", title);
    return post(form);
  };
  const said = async (res: Response) => [res.status, (await res.json()).error];

  it("a Word file, Markdown, plain text and a saved web page each make a course named after what they say themselves", async () => {
    const files: [string, Uint8Array | string, string, string, string][] = [
      ["lecture 3.docx", await makeDocx({ body: styled("Titel", "Tides, by the Moon") + styled("berschrift1", "Two bulges") + p(words) }), "docx", "Tides, by the Moon", "docx"],
      ["w3.md", `# Tides and boats\n\n${words}`, "markdown", "Tides and boats", "file"],
      ["week-3_tides.txt", words, "text", "Week 3 tides", "file"],
      ["saved.html", `<!doctype html><html><head><title>Tides, explained</title></head><body><article><h1>Tides, explained</h1><p>${words}</p></article></body></html>`, "web", "Tides, explained", "web"],
    ];
    for (const [name, data, form, title, from] of files) {
      const res = await send(name, data);
      expect(res.status, name).toBe(201);
      const { courseId } = await res.json();
      expect(documentOf((await mapRow(courseId)).material), name).toMatchObject({ title, document: { form, named: false } });
      expect((await mapRow(courseId)).topic).toBe(name);
      await finished(courseId);
      expect(await readMap(courseId), name).toMatchObject({ from, reading: { pages: null, words: "We read all of it.", notes: [] } });
      // The brief's title, because they gave it none.
      expect((await courseRow(courseId)).title, name).toBe("How the tides work");
    }
    const { courseId } = await (await send("w3.md", `# Tides\n\n${words}`, "My own name")).json();
    await finished(courseId);
    expect((await courseRow(courseId)).title).toBe("My own name");
  }, 120_000);

  it("says what is the matter with what can't be read, and gives today's course back", async () => {
    const { db: rows, spending } = await import("../../lib/db");
    const before = (await rows.select().from(maps)).length;
    await rows.delete(spending);
    const bytes = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));
    expect(await said(await send("old.doc", bytes("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")))).toEqual([415, copy.documents.oldWord]);
    expect(await said(await send("tides.pdf", bytes("\x89PNG\r\n\x1a\n\0\0")))).toEqual([415, copy.documents.kind]);
    expect(await said(await send("tides.pdf", "%PDF-1.7 and then nothing of a PDF"))).toEqual([415, copy.documents.broken]);
    expect(await said(await send("tides.docx", bytes("PK\x03\x04 and then nothing of a zip")))).toEqual([415, copy.documents.broken]);
    expect(await said(await send("tides.txt", "Too little."))).toEqual([422, copy.documents.notTeachable]);
    // One that went wrong on its way to them: nothing at all in it, or nothing but empty lines.
    for (const text of ["", "\n \n"]) expect(await said(await send("tides.txt", text))).toEqual([422, copy.documents.fileEmpty]);
    // A pasted text that is nothing but a link is opened, and never one into our own network.
    expect(await said(await post(JSON.stringify({ text: " http://127.0.0.1:1/ " }), true))).toEqual([422, copy.documents.link]);
    expect((await rows.select().from(maps)).length).toBe(before);
    expect((await rows.select().from(spending)).map((s) => s.amount).filter((n) => n !== 0)).toEqual([]);
  }, 60_000);

  it("may take five minutes, because a long book is read before the answer", () => expect(route.maxDuration).toBe(300));
});

describe("a slide that shows one of the PDF's pictures", () => {
  it("is checked, rendered with the picture in it, and kept with the picture's own address", async () => {
    const pdf = await readPdf(makePdf(TIDES));
    const { saveAsset } = await import("../../lib/ingest/files");
    const courseId = "c_render0001";
    const article = doc.pdfArticle(pdf, "How the tides work", await Promise.all(pdf.pictures.map((p) => saveAsset(courseId, p.webp, "image/webp"))));
    slideReply = `<section data-slide class="concept_diagram" lang="en">
<h1>Why the far side bulges too</h1>
<div class="body">
<figure><img data-picture="1" alt="The two bulges of water around the Earth"><figcaption>Picture 1 of the notes.</figcaption></figure>
<ul class="points"><li><h3>Near side</h3><p>The Moon pulls the water towards it.</p></li><li><h3>Far side</h3><p>The Earth is pulled away from the water.</p></li></ul>
</div>
<p class="source">Source: “How the tides work”, p. 1</p>
<!-- summary: The two bulges, one under the Moon and one on the far side. -->
</section>`;
    const unit = { n: 1, title: "Two bulges", sections: [section("Why the far side bulges too", "concept_diagram")] as never };
    const ctx = { courseId, brief: { ...briefReply, searches: [] }, articles: [article], units: [{ ...unit, about: "About." }] };
    const madeSlide = await withBrowser((browser) => makeSlide(browser, ctx, unit, 0));
    expect(madeSlide).toMatchObject({ fallback: false, repairs: 0 });
    expect(madeSlide!.html).toContain(`src="${article.document.pictures[0].url}"`);
    expect(madeSlide!.html).not.toContain("data:image/webp");
    expect(calls.filter((c) => c.role === "repair")).toEqual([]);
    expect(fs.existsSync(path.join(dir, "courses", courseId, "assets"))).toBe(true);
  }, 60_000);
});
