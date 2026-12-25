// The import box, the part before anything is sent: which files are slides, which are something to read, what is left out, and
// that a name goes along only when they typed one. How it looks and works in a browser: tests/roadmap/import.drive.ts.
import { afterEach, describe, expect, it, vi } from "vitest";
import { box, EMPTY, measured, nameOf, type Box, type Does } from "../../components/course/box";
import { ACCEPT, pick } from "../../components/course/picked";
import { putSlides, whyNot } from "../../components/course/ui";
import { sendDocument } from "../../lib/client/uploads";
import { copy } from "../../lib/copy";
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

describe("what is in the box", () => {
  const doc = (name: string): Does => ({ does: "chose", picked: { document: file(name), slides: [], left: [], aside: [] } });
  const slides = (name: string): Does => ({ does: "chose", picked: { document: null, slides: [file(name)], left: [], aside: [] } });
  const nothing: Does = { does: "chose", picked: { document: null, slides: [], left: ["photo.png"], aside: [] } };
  const named = (name: string): Does => ({ does: "named", name }), wrote = (text: string): Does => ({ does: "wrote", text });
  const after = (...all: Does[]): Box => all.reduce(box, EMPTY);
  const name = (...all: Does[]) => nameOf(after(...all));

  it("a name typed for one file doesn't go to the next, and slides are called after their own file again", () => {
    expect(name(slides("decay.html"), named("My decay notes"))).toBe("My decay notes");
    expect(name(slides("decay.html"), named("My decay notes"), slides("volcano deck.html"))).toBe("Volcano deck");
    expect(name(doc("decay.pdf"), named("My decay notes"), doc("volcano.pdf"))).toBe("");
    expect(name({ does: "toText" }, wrote("A text."), named("My decay notes"), { does: "toFiles" }, slides("volcano deck.html"))).toBe("Volcano deck");
    expect(name(doc("decay.pdf"), named("My decay notes"), { does: "pasted", text: "Something else." })).toBe("");
  });

  it("a name typed before there is anything goes with the first thing they give, and one for a file with the same file in another form", () => {
    const first: Does[] = [{ does: "toText" }, named("My tides")];
    expect([name(...first, wrote("A text.")), name(...first, { does: "pasted", text: "A text." }), name(...first, { does: "toFiles" }, slides("week 3.html"))]).toEqual(["My tides", "My tides", "My tides"]);
    // "Save it as a PDF there and choose the PDF here."
    expect(name(doc("week-3 tides.docx"), named("My tides"), { does: "failed", error: "x" }, doc("week-3 tides.pdf"))).toBe("My tides");
  });

  it("the file and the text each keep their own name while they look at the other one", () => {
    const both: Does[] = [doc("a.pdf"), named("The file"), { does: "pasted", text: "Words." }, named("The text")];
    expect([name(...both), name(...both, { does: "toFiles" }), name(...both, { does: "toFiles" }, { does: "toText" })]).toEqual(["The text", "The file", "The text"]);
  });

  it("what was said about a text goes away once it's another text, and what is on its way stays as it is", () => {
    const refused: Does[] = [{ does: "toText" }, wrote("example.org/x"), { does: "sent" }, { does: "failed", error: "We couldn't open that link." }];
    expect(after(...refused)).toMatchObject({ state: "failed", error: "We couldn't open that link." });
    expect(after(...refused, wrote("A proper text."))).toMatchObject({ state: "idle", error: null, text: "A proper text." });
    expect(after(...refused, named("Tides")).error).toBe("We couldn't open that link.");
    expect(after({ does: "toText" }, wrote("a"), { does: "sent" }, wrote("b"), doc("a.pdf"))).toMatchObject({ state: "sending", text: "a", pasting: true });
  });

  it("files we can't read change nothing but the words under it", () => {
    expect(after(doc("a.pdf"), named("Tides"), nothing)).toMatchObject({ state: "none", picked: { document: { name: "a.pdf" } }, names: { files: "Tides" } });
  });

  it("says under a text what is missing, and nothing is missing from a link", () => {
    expect(measured("Photosynthesis is how plants make sugar.")).toEqual({ fits: false, tooLong: false, line: copy.importer.short(40, 120) });
    expect(measured(" ")).toEqual({ fits: false, tooLong: false, line: copy.importer.count(0, 60_000) });
    expect(measured("a".repeat(120))).toEqual({ fits: true, tooLong: false, line: copy.importer.count(120, 60_000) });
    expect(measured("a b".repeat(30_000))).toMatchObject({ fits: false, tooLong: true });
    expect(measured("example.org/tides")).toEqual({ fits: true, tooLong: false, line: copy.importer.isLink });
    expect(measured("http://localhost:3130/about")).toMatchObject({ fits: false, line: copy.importer.short(27, 120) });
  });
});

describe("slides that a course doesn't take", () => {
  afterEach(() => vi.unstubAllGlobals());
  const put = (status: number, body: object) => {
    vi.stubGlobal("fetch", async () => Response.json(body, { status }));
    return putSlides("c_1", [file("a.pptx")]).catch((e: unknown) => whyNot(e, "Ordinary."));
  };
  it("give the server's reason, and files nobody could read their names", async () => {
    expect(await put(413, { error: copy.error.uploadTooBig })).toBe(copy.error.uploadTooBig);
    expect(await put(415, { uploads: null, slideIds: [], skipped: ["a.pptx"] })).toEqual(["a.pptx"]);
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
