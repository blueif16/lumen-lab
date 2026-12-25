// Any file or link a learner can make a course from → its text, by one door. What kind it is shows in its bytes; its name
// and what a server calls it only help where bytes say nothing.
import { fetchPublic } from "./browser";
import { readDocx } from "./docx";
import type { ReadDocument } from "./document";
import { decodeHtml } from "./html";
import { readPdf } from "./pdf";
import { BadFile } from "./pptx";
import { decodeText, readText } from "./text";
import { readWebPage } from "./webpage";
import type { DocumentForm } from "../roadmap/source";

export interface ReadFile { doc: ReadDocument; form: DocumentForm }

/** What the box can take, for its `accept`. Slides (.pptx, .html decks) are imported as they are instead. */
export const MATERIAL_FILES = [".pdf", ".docx", ".md", ".markdown", ".txt", ".html", ".htm"];

const ZIP = 0x04034b50;
const starts = (data: Uint8Array, bytes: string, within = 1) => Buffer.from(data.buffer, data.byteOffset, Math.min(data.length, bytes.length + within)).includes(bytes, 0, "latin1");

/** Throws BadFile: "not something to read" for a kind we can't, and the readers' own reasons. Its text is made one kind of space and script. */
export async function readMaterial(data: Uint8Array, name: string, type = ""): Promise<ReadFile> {
  if (starts(data, "%PDF-", 1024)) return { form: "pdf", doc: await readPdf(data) };
  if (data.length > 4 && Buffer.from(data.buffer, data.byteOffset, 4).readUInt32LE(0) === ZIP) return { form: "docx", doc: await readDocx(data) };
  // Old Word files and a Word file with a password begin with the same bytes.
  if (starts(data, "\xd0\xcf\x11\xe0")) throw new BadFile("an old Word file, or one with a password");
  const head = Buffer.from(data.buffer, data.byteOffset, Math.min(data.length, 4096)).toString("latin1");
  if (/html/i.test(type) || /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<(!doctype html|html|head|body)\b/i.test(head.replace(/^\u00ef\u00bb\u00bf/, "")) || (/\.html?$/i.test(name) && /<\w+[^>]*>/.test(head))) {
    return { form: "web", doc: readWebPage(decodeHtml(Buffer.from(data.buffer, data.byteOffset, data.length))) };
  }
  // A picture, a film or a program has bytes that no text has.
  const wide = (data[0] === 0xff && data[1] === 0xfe) || (data[0] === 0xfe && data[1] === 0xff);
  if (!wide && data.subarray(0, 4096).some((b) => b === 0 || (b < 9) || (b > 13 && b < 27))) throw new BadFile("not something to read");
  return { form: /\.(md|markdown)$/i.test(name) || /markdown/i.test(type) ? "markdown" : "text", doc: readText(decodeText(data)) };
}

/** "example.org/notes" → its address, or null when it isn't one. */
export function linkIn(text: string): URL | null {
  const t = text.trim();
  if (/\s/.test(t) || t.length > 2_000) return null;
  const url = URL.canParse(t) ? new URL(t) : /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(t) && URL.canParse(`https://${t}`) ? new URL(`https://${t}`) : null;
  return url && /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url : null;
}

/**
 * What is behind a link: a page, a PDF or any other file we read. It goes through the same fetch as everything else an
 * upload names, which reaches public addresses only, after every redirect too (./browser.ts).
 */
export async function readLink(url: URL): Promise<ReadFile & { link: string }> {
  const { body, contentType } = await fetchPublic(url).catch((e: Error) => { throw new BadFile(`the link gave nothing: ${e.message}`); });
  const read = await readMaterial(new Uint8Array(body.buffer, body.byteOffset, body.length), decodeURIComponent(url.pathname.split("/").at(-1) ?? "").slice(0, 200), contentType);
  return { ...read, link: url.href };
}
