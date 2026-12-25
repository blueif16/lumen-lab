// Writes small Word files for the tests, with the parts and the names Word itself writes. The body is given as Word's XML,
// through a few helpers for what comes up often.
import JSZip from "jszip";

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** A run. `props`: Word's own, such as '<w:b/>'. */
export const r = (text: string, props = "") => `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
/** A paragraph from runs or words. `props`: Word's own, such as a style. */
export const p = (inside: string, props = "") => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${inside.startsWith("<") ? inside : r(inside)}</w:p>`;
export const styled = (style: string, text: string, more = "") => p(text, `<w:pStyle w:val="${style}"/>${more}`);
export const item = (text: string, list = 1, level = 0) => p(text, `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${list}"/></w:numPr>`);
export const table = (rows: string[][]) => `<w:tbl><w:tblPr/>${rows.map((row) => `<w:tr>${row.map((c) => `<w:tc><w:tcPr/>${c.startsWith("<") ? c : p(c)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
/** Word's mark for "a page began here when I last laid it out". */
export const PAGE = "<w:r><w:lastRenderedPageBreak/></w:r>";
export const picture = (id: string, alt = "", widePt = 300) => `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="${widePt * 12_700}" cy="2000000"/><wp:docPr id="1" name="Picture 1" descr="${esc(alt)}"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;

const style = (id: string, name: string, more = "") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${more}</w:style>`;
/** As a German Word names them: the ids are translated, the names behind them aren't. */
const STYLES = [
  style("Standard", "Normal", '<w:rPr><w:sz w:val="22"/></w:rPr>'), style("Titel", "Title", '<w:basedOn w:val="Standard"/><w:rPr><w:sz w:val="56"/></w:rPr>'),
  style("berschrift1", "heading 1", '<w:basedOn w:val="Standard"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr>'),
  style("berschrift2", "heading 2", '<w:basedOn w:val="berschrift1"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr>'),
  style("Kapitel", "Mein Kapitel", '<w:basedOn w:val="berschrift1"/>'), style("Verzeichnis1", "toc 1"), style("Beschriftung", "caption"),
].join("");
const level = (n: number, format: string, text: string) => `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/></w:lvl>`;
const NUMBERING = `<w:abstractNum w:abstractNumId="0">${level(0, "bullet", "")}${level(1, "bullet", "o")}</w:abstractNum><w:abstractNum w:abstractNumId="1">${level(0, "decimal", "%1.")}${level(1, "lowerLetter", "%2)")}</w:abstractNum>`
  + `<w:abstractNum w:abstractNumId="2">${level(0, "decimal", "%1")}${level(1, "decimal", "%1.%2")}</w:abstractNum>`
  + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num>';

export interface DocxSpec { body: string; title?: string; pages?: number; footnotes?: Record<string, string>; media?: Record<string, { name: string; data: Buffer }>; more?: Record<string, string> }

export async function makeDocx({ body, title = "", pages = 1, footnotes, media = {}, more = {} }: DocxSpec): Promise<Uint8Array> {
  const zip = new JSZip();
  const xml = (name: string, inside: string) => zip.file(name, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${inside}`);
  const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`;
  xml("_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel("rId1", "officeDocument", "word/document.xml")}</Relationships>`);
  xml("word/_rels/document.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel("s", "styles", "styles.xml")}${rel("n", "numbering", "numbering.xml")}${footnotes ? rel("f", "footnotes", "footnotes.xml") : ""}${
    Object.entries(media).map(([id, m]) => rel(id, "image", `media/${m.name}`)).join("")}<Relationship Id="away" Type="${REL}/image" Target="http://169.254.169.254/x.png" TargetMode="External"/></Relationships>`);
  xml("word/document.xml", `<w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`);
  xml("word/styles.xml", `<w:styles ${NS}>${STYLES}</w:styles>`);
  xml("word/numbering.xml", `<w:numbering ${NS}>${NUMBERING}</w:numbering>`);
  if (footnotes) xml("word/footnotes.xml", `<w:footnotes ${NS}><w:footnote w:type="separator" w:id="-1"><w:p/></w:footnote>${Object.entries(footnotes).map(([id, t]) => `<w:footnote w:id="${id}">${p(t)}</w:footnote>`).join("")}</w:footnotes>`);
  xml("docProps/core.xml", `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title></cp:coreProperties>`);
  xml("docProps/app.xml", `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Pages>${pages}</Pages></Properties>`);
  for (const m of Object.values(media)) zip.file(`word/media/${m.name}`, m.data);
  for (const [name, inside] of Object.entries(more)) zip.file(name, inside);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
