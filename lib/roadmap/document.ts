// A course map made from the student's own material: a PDF, or text they pasted (notes, an article, anything to learn).
// The material takes the place of the Wikipedia articles (lib/roadmap/material.ts) as the map's one article, and the rest
// is the course-map pipeline's own: a brief read from the material, the plan, the units and their slides written by the
// model in the kit's templates, then the import (measure, digest, pack). So such a course plays like any other.
//
// The map row is made with its material already in it, so a restart while it is planned can tell it from a map of a
// topic (planMap in lib/roadmap/pipeline.ts asks documentOf, in ./source.ts).
import { z } from "zod";
import { copy } from "../copy";
import { db, maps } from "../db";
import { createCourse } from "../ingest/courses";
import { saveAsset } from "../ingest/files";
import type { PdfDocument } from "../ingest/pdf";
import { DOC_BRIEF_SYSTEM, docBriefUser } from "../prompts/documents";
import { askJson } from "./plan";
import type { MapBrief } from "./records";
import type { DocPicture, DocumentArticle } from "./source";
import { ownerOf } from "./visitor";

/** Pasted text: below `min` it is a topic, which the search box takes; `max` is what the prompts get in full. */
export const TEXT_LIMITS = { min: 120, max: 60_000 };
/**
 * The most material the plan and each slide's prompt get, about 15,000 tokens: some 25 pages of dense text. Wikipedia
 * maps get up to 34,000 characters. A longer document keeps a part of every section (fitMaterial).
 */
export const MATERIAL_CHARS = 60_000;

/* ---------- text ---------- */

/** Line breaks made plain, control characters and runs of blank lines taken out. */
export function cleanText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\ufeff]/g, "").replace(/\u00a0/g, " ")
    .replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

/** Parts that only list other places to read, or thank people. Numbering such as "7." or "A." in front is allowed. */
const NOT_CONTENT = /^(?:[\dA-Z]{1,3}[.)]?\s+)?(references|bibliography|works cited|literature cited|sources|acknowledge?ments?|literatur(verzeichnis)?|quellen|danksagung|références|bibliographie|remerciements|referencias|bibliografía|agradecimientos|参考文献|致谢|参考资料)$/i;

const HEADING = /^(#{1,6})\s+(.+)$/;

/** Drops the reference lists and acknowledgements, with what is under them, up to the next heading of their level or above. */
export function dropNotContent(text: string): string {
  const out: string[] = [];
  let skipping = 0;
  for (const para of text.split("\n\n")) {
    const h = HEADING.exec(para);
    if (h && skipping && h[1].length <= skipping) skipping = 0;
    if (h && !skipping && NOT_CONTENT.test(h[2].trim())) skipping = h[1].length;
    if (!skipping) out.push(para);
  }
  return out.join("\n\n");
}

/**
 * Cuts the material to `max` characters, at the end of a paragraph. Every section keeps a share as long as it is, and at
 * least its beginning, so the plan sees the whole document and not only its first pages.
 */
export function fitMaterial(text: string, max = MATERIAL_CHARS): string {
  if (text.length <= max) return text;
  const sections: string[] = [];
  for (const para of text.split("\n\n")) {
    if (!sections.length || HEADING.test(para)) sections.push(para);
    else sections[sections.length - 1] += `\n\n${para}`;
  }
  const marker = "\n\n[…]";
  const floor = Math.min(600, Math.floor(max / sections.length));
  const room = max - sections.length * marker.length;
  const shares = sections.map((s) => Math.max(floor, Math.floor((room * s.length) / text.length)));
  const scale = Math.min(1, room / shares.reduce((a, b) => a + b, 0));
  return sections.map((s, i) => {
    const share = Math.floor(shares[i] * scale);
    if (s.length <= share) return s;
    const cut = s.slice(0, share);
    const end = Math.max(cut.lastIndexOf("\n\n"), cut.lastIndexOf(". ") + 1);
    return `${(end > share * 0.5 ? cut.slice(0, end) : cut).trimEnd()}${marker}`;
  }).join("\n\n").slice(0, max);
}

export function textArticle(text: string, name: string): DocumentArticle {
  const clean = cleanText(text);
  const kept = fitMaterial(dropNotContent(clean));
  return { title: name, url: "", text: kept, document: { kind: "text", pages: null, read: null, pictures: [], chars: clean.length, kept: kept.length } };
}

/* ---------- a PDF ---------- */

const pictureMark = (p: { n: number; page: number; caption: string }) => `[Picture ${p.n}, page ${p.page}${p.caption ? `: ${p.caption}` : ""}]`;

/**
 * The PDF as the prompts read it: headings as "## …" (the title is the article's own), a "[Page 4]" line where each page
 * starts, so slides can say where their facts are, and each picture where it stands, by its number.
 * `urls`: where each of `doc.pictures` was saved, null for one that couldn't be; those are left out.
 */
export function pdfArticle(doc: PdfDocument, name: string, urls: (string | null)[]): DocumentArticle {
  const pictures: (DocPicture & { before: number })[] = [];
  doc.pictures.forEach((p, i) => {
    const url = urls[i];
    if (url) pictures.push({ n: pictures.length + 1, url, width: p.width, height: p.height, page: p.page, caption: p.caption, before: p.before });
  });
  const parts: string[] = [];
  let page = 0;
  const pageLine = (n: number) => { if (n !== page) { parts.push(`[Page ${n}]`); page = n; } };
  doc.blocks.forEach((b, i) => {
    for (const p of pictures.filter((x) => x.before === i)) { pageLine(p.page); parts.push(pictureMark(p)); }
    pageLine(b.page);
    parts.push(b.kind === "heading" ? `${"#".repeat(b.level + 1)} ${b.text}` : b.text);
  });
  for (const p of pictures.filter((x) => x.before >= doc.blocks.length)) { pageLine(p.page); parts.push(pictureMark(p)); }
  const full = parts.join("\n\n");
  const kept = fitMaterial(dropNotContent(full));
  return {
    title: name, url: "", text: kept,
    document: { kind: "pdf", pages: doc.pages, read: doc.read, pictures: pictures.map((p) => ({ n: p.n, url: p.url, width: p.width, height: p.height, page: p.page, caption: p.caption })), chars: full.length, kept: kept.length },
  };
}

/* ---------- the brief ---------- */

const briefSchema = z.object({ teachable: z.boolean(), title: z.string(), audience: z.string(), language: z.string() });
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

function checkDocBrief(b: z.infer<typeof briefSchema>): string[] {
  if (!b.teachable) return [];
  const out: string[] = [];
  if (!clean(b.title) || clean(b.title).length > 80) out.push("title: write a title of up to 60 characters.");
  if (!/^[a-z]{2,3}(-[a-z]+)?$/i.test(clean(b.language))) out.push("language: a two-letter code, such as \"en\".");
  return out;
}

/** The course the material makes: its title, audience and language. null: nothing in it can be taught. */
export async function readDocumentBrief(doc: DocumentArticle, affinityKey: string, signal?: AbortSignal): Promise<MapBrief | null> {
  const b = await askJson({ system: DOC_BRIEF_SYSTEM, user: docBriefUser(doc), schema: briefSchema, check: checkDocBrief, affinityKey, nodeKey: "brief", signal });
  if (!b.teachable) return null;
  return { title: clean(b.title).slice(0, 80), audience: clean(b.audience).slice(0, 120) || "adults new to the topic", language: clean(b.language).toLowerCase(), searches: [] };
}

/* ---------- the rows ---------- */

/**
 * Makes the course and its map, with the material in it, ready to be planned (planInBackground). The pictures are saved
 * with the course's files first, because the material names them by their address. `topic` is what the course page says
 * it was made from: the file's name, or the name given to the text.
 */
export async function createDocumentMap(opts: {
  owner: string; title: string; named: boolean; topic: string; pictures?: Uint8Array[]; article: (urls: (string | null)[]) => DocumentArticle;
}): Promise<string> {
  const course = await createCourse(opts.title, null, ownerOf(opts.owner));
  const urls = (opts.pictures ?? []).map((p) => saveAsset(course.id, p, "image/webp"));
  const article = opts.article(urls);
  article.document.named = opts.named;
  await db.insert(maps).values({
    courseId: course.id, topic: opts.topic, owner: opts.owner, status: "planning", catalog: null, createdAt: Date.now(),
    material: [article], progress: { done: 0.05, note: copy.maps.notes.brief },
  });
  return course.id;
}
