// The import box, the part before anything is sent: which files are slides, which are something to read, what is left out, and
// that a name goes along only when they typed one. How it looks and works in a browser: tests/roadmap/import.drive.ts.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACCEPT, pick } from "../../components/course/picked";
import { sendDocument } from "../../lib/client/uploads";
import { linkIn } from "../../lib/ingest/link";
import { MATERIAL_FILES } from "../../lib/roadmap/source";

const file = (name: string, text = "x") => new File([text], name);
const PROSE = `<p>${"The Moon pulls the water on the near side harder than the Earth under it, and so there are two tides a day. ".repeat(4)}</p>`;
const article = (name: string) => file(name, `<!doctype html><html><body><nav>Home</nav><article><h1>Tides</h1>${PROSE.repeat(8)}</article></body></html>`);
const deck = (name: string) => file(name, "<!doctype html><section data-slide><h1>Tides</h1><p>Two a day.</p></section>");
const names = async (...files: File[]) => {
  const { document, slides, left, aside } = await pick(files);
  return { document: document?.name ?? null, slides: slides.map((f) => f.name), left, aside };
};

describe("the files somebody gives the box", () => {
  it("are something to read or slides, by what they are", async () => {
    for (const name of ["Notes.PDF", "essay.docx", "week 3.md", "a.markdown", "notes.txt"]) expect(await names(file(name)), name).toEqual({ document: name, slides: [], left: [], aside: [] });
    expect(await names(file("Lecture 10.pptx"), deck("Lecture 2.html"))).toEqual({ document: null, slides: ["Lecture 2.html", "Lecture 10.pptx"], left: [], aside: [] });
  });

  it("an article saved from the web is something to read, and one page of a deck with much text on it is still a slide", async () => {
    expect(await names(article("tides.html"))).toEqual({ document: "tides.html", slides: [], left: [], aside: [] });
    expect(await names(deck("1.html"), article("2.html"), deck("3.html"))).toEqual({ document: null, slides: ["1.html", "2.html", "3.html"], left: [], aside: [] });
  });

  it("names what it leaves out, and why: a kind we can't read, or a second document", async () => {
    expect(await names(file("photo.png"), file("b.docx"), file("a.pdf"), file("c.pptx"))).toEqual({ document: "a.pdf", slides: [], left: ["photo.png"], aside: ["b.docx", "c.pptx"] });
    expect(await names(file("photo.png"), file("old.doc"))).toEqual({ document: null, slides: [], left: ["old.doc", "photo.png"], aside: [] });
  });

  it("can all be chosen: what the server reads, and slides", () => {
    expect(ACCEPT.split(",").sort()).toEqual([".pptx", ...MATERIAL_FILES].sort());
  });
});

describe("what is sent for a document", () => {
  afterEach(() => vi.unstubAllGlobals());
  const sent = async (title: string, upload: object | null) => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => { calls.push({ url, init }); return Response.json(url.endsWith("/sign") ? { upload } : { courseId: "c_1" }); });
    await sendDocument(new File(["words"], "week-3.docx", { type: "application/x-word" }), title);
    return calls;
  };

  it("has a name only when they typed one, so that a course is called after what the document says", async () => {
    const form = async (title: string) => (await sent(title, null)).at(-1)!.init.body as FormData;
    expect([...(await form("")).keys()]).toEqual(["file"]);
    expect((await form("Tides")).get("title")).toBe("Tides");
    const [, put, made] = await sent("", { path: "incoming/x/y", url: "https://bucket.test/y" });
    expect(new Headers(put.init.headers).get("content-type")).toBe("application/x-word");
    expect(JSON.parse(made.init.body as string)).toEqual({ staged: { path: "incoming/x/y", name: "week-3.docx" } });
  });

  it("a link alone is enough, however short", () => {
    expect(linkIn(" en.wikipedia.org/wiki/Tide \n")).not.toBeNull();
    expect(linkIn("tides and the moon")).toBeNull();
  });
});
