import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { readDocx } from "../../lib/ingest/docx";
import { parseXml, textIn } from "../../lib/ingest/ooxml";
import { item, makeDocx, p, PAGE, picture, r, styled, table } from "../fixtures/make-docx";

const read = async (body: string, more = {}) => readDocx(await makeDocx({ body, ...more }));
const lines = (d: Awaited<ReturnType<typeof read>>) => d.blocks.map((b) => `${"#".repeat(b.level)}${b.level ? " " : ""}${b.text}`);

describe("reading a Word file", () => {
  it("takes headings from the styles, whatever language and name they have, and leaves the contents out", async () => {
    const d = await read([styled("Titel", "Die Gezeiten"), styled("Verzeichnis1", "Der Mond\t3"), styled("berschrift1", "Der Mond"), p("Er zieht das Wasser an."), styled("berschrift2", "Zwei Flutberge"), p("Einer liegt gegenüber."), styled("Kapitel", "Die Sonne"), p("Sie zieht schwächer.")].join(""));
    expect(d).toMatchObject({ title: "Die Gezeiten", pages: null });
    expect(lines(d)).toEqual(["# Der Mond", "Er zieht das Wasser an.", "## Zwei Flutberge", "Einer liegt gegenüber.", "# Die Sonne", "Sie zieht schwächer."]);
  });

  it("finds headings that were only made bold or larger, when there are no others", async () => {
    const big = '<w:sz w:val="32"/>';
    const d = await read([p(r("Tides", `<w:b/>${big}`)), p("The sea rises twice a day."), p(r("Why twice", "<w:b/>")), p("There are two bulges."), p(r("Remember: ", "<w:b/>") + r("the far one is there too.")), p(r("Boats", `<w:b/>${big}`)), p("They wait.")].join(""));
    expect(lines(d)).toEqual(["# Tides", "The sea rises twice a day.", "## Why twice", "There are two bulges.", "Remember: the far one is there too.", "# Boats", "They wait."]);
  });

  it("keeps raised and lowered characters, formulas, tables, lists and their numbers", async () => {
    const math = (inside: string) => `<w:p><m:oMathPara><m:oMath>${inside}</m:oMath></m:oMathPara></w:p>`;
    const mr = (t: string) => `<m:r><m:t>${t}</m:t></m:r>`;
    const d = await read([
      p(r("Water is H") + r("2", '<w:vertAlign w:val="subscript"/>') + r("O and the area is r") + r("2", '<w:vertAlign w:val="superscript"/>') + r(".")),
      math(`<m:f><m:num>${mr("a+b")}</m:num><m:den><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${mr("c")}</m:e></m:rad></m:den></m:f>${mr("=")}<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub>${mr("i=1")}</m:sub><m:sup>${mr("n")}</m:sup><m:e><m:sSup><m:e>${mr("x")}</m:e><m:sup>${mr("2")}</m:sup></m:sSup></m:e></m:nary>`),
      item("First point"), item("Second point"), item("Under it", 1, 1), p("Then:"), item("Weigh it", 2), item("on a scale", 2, 1), item("Write it down", 2),
      table([["Plan", "Price"], ["Small", "3 euros"], ["Large", ""]]),
      table([[p("Only a frame around this text.")]]),
    ].join(""));
    expect(lines(d)).toEqual([
      "Water is H_2O and the area is r^2.", "(a+b)/(√(c))=∑_{i=1}^n x^2", "• First point\n• Second point\n• Under it", "Then:", "1. Weigh it\na) on a scale\n2. Write it down",
      "Plan | Price\nSmall | 3 euros\nLarge | ", "Only a frame around this text.",
    ]);
  });

  it("numbers headings the way Word shows them, and reads footnotes where they belong", async () => {
    const numbered = (style: string, level: number, text: string) => p(text, `<w:pStyle w:val="${style}"/><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="3"/></w:numPr>`);
    const d = await read([styled("Titel", "Notes"), numbered("berschrift1", 0, "Tides"), numbered("berschrift2", 1, "Spring"), numbered("berschrift2", 1, "Neap"), numbered("berschrift1", 0, "Boats"), p(`${r("They wait")}<w:r><w:footnoteReference w:id="2"/></w:r>${r(".")}`)].join(""), { footnotes: { 2: "Up to six hours." } });
    expect(lines(d)).toEqual(["# 1 Tides", "## 1.1 Spring", "## 1.2 Neap", "# 2 Boats", "They wait (Up to six hours.)."]);
  });

  it("gives pages only when Word's own marks and its count agree", async () => {
    const body = [p("One."), p(PAGE + r("Two begins here and goes on over") + PAGE + r(" to three.")), p("Three.")].join("");
    const d = await read(body, { pages: 3 });
    expect(d).toMatchObject({ pages: 3, read: 3 });
    expect(d.blocks.map((b) => [b.page, b.pageEnd ?? b.page])).toEqual([[1, 1], [1, 3], [3, 3]]);
    expect(await read(body, { pages: 1 })).toMatchObject({ pages: null, blocks: [{ page: null }, { page: null }, { page: null }] });
    expect(await read(p("A long text by a program that lays nothing out."), { pages: 1 })).toMatchObject({ pages: null });
  });

  it("leaves out what was deleted or hidden, and reads a text box once", async () => {
    const box = (words: string) => `<w:txbxContent>${p(words)}</w:txbxContent>`;
    const d = await read([
      `<w:p>${r("Kept")}<w:del w:id="1"><w:r><w:delText>gone</w:delText></w:r></w:del><w:ins w:id="2">${r(" and added")}</w:ins>${r("secret", "<w:vanish/>")}</w:p>`,
      `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx>${box("In a box.")}</wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict>${box("In a box.")}</w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`,
      `<w:sdt><w:sdtContent>${p("In a form field.")}</w:sdtContent></w:sdt>`,
    ].join(""));
    expect(lines(d)).toEqual(["Kept and added", "In a box.", "In a form field."]);
  });

  it("keeps its pictures with their captions, and counts the ones it can't read", async () => {
    const png = await sharp({ create: { width: 400, height: 200, channels: 3, background: "#4a7" } }).png().toBuffer();
    const d = await read([p("Before."), picture("a"), styled("Beschriftung", "Abbildung 1: Der Mond"), p("Between."), picture("b", "A boat in the harbour"), picture("icon", "", 20), picture("emf"), picture("away"), p("After.")].join(""), {
      media: { a: { name: "image1.png", data: png }, b: { name: "image2.png", data: await sharp(png).negate().png().toBuffer() }, icon: { name: "image3.png", data: await sharp(png).blur(3).png().toBuffer() }, emf: { name: "image4.emf", data: Buffer.from("not a picture we can read") } },
    });
    expect(d.pictures.map(({ caption, before, width, height, page }) => ({ caption, before, width, height, page }))).toEqual([
      { caption: "Abbildung 1: Der Mond", before: 1, width: 400, height: 200, page: null }, { caption: "A boat in the harbour", before: 2, width: 400, height: 200, page: null },
    ]);
    expect(d.morePictures).toBe(1);
    expect(lines(d)).toEqual(["Before.", "Between.", "After."]);
  });

  it("refuses what isn't a Word file", async () => {
    await expect(readDocx(new TextEncoder().encode("PK not really"))).rejects.toMatchObject({ name: "Error" });
    const { default: JSZip } = await import("jszip");
    await expect(readDocx(await new JSZip().file("a.txt", "x").generateAsync({ type: "uint8array" }))).rejects.toThrow("no document inside");
    await expect(readDocx(await makeDocx({ body: "<w:sdt><w:sdtContent>".repeat(500) }))).rejects.toThrow("nested too deep");
  });

  it("reads XML under any prefix, and no entity of its own", () => {
    const root = parseXml('<?xml version="1.0"?><!DOCTYPE x><x:document xmlns:x="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><!-- <x:t>no</x:t> --><x:t a="1 &amp; 2">A &lt; B &#x3b1; &bomb;<![CDATA[ <raw> ]]></x:t><x:br/></x:document>');
    expect(root).toMatchObject({ name: "w:document", children: [{ name: "w:t", attrs: { a: "1 & 2" } }, { name: "w:br" }] });
    expect(textIn(root)).toBe("A < B α &bomb; <raw> ");
  });
});
