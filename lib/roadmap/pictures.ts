// The material's pictures on a map slide (lib/roadmap/document.ts). The model writes <img data-picture="2" alt="…"> with no
// address. A made slide is rendered in a frame that lets pictures in only as data: URLs, so for the render each picture
// gets its bytes in a data: URL; the finished snapshot then gets the picture's own address back (/api/assets/…), which is
// how the import and the student's frame load the pictures of any uploaded slide.
import { assetBytes } from "../ingest/files";
import type { FrameIssue } from "../types";
import type { DocPicture } from "./source";

const IMG = /<img\b[^>]*>/gi;
const NUMBER = /\sdata-picture\s*=\s*["']?(\d+)/i;
const SRC = /\ssrc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
const SIZE = /\s(width|height)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;

const issue = (message: string): FrameIssue => ({ kind: "error", message });
const numbered = (html: string) => [...html.matchAll(IMG)].map((m) => ({ tag: m[0], n: Number(NUMBER.exec(m[0])?.[1] ?? NaN) }));

/** What is wrong with the pictures a slide asks for, for the repair. */
export function pictureIssues(html: string, pictures: DocPicture[]): FrameIssue[] {
  const imgs = numbered(html);
  if (!imgs.length) return [];
  const known = pictures.map((p) => p.n);
  // A unit of a long document has only the pictures on its own pages, so the numbers can have gaps.
  const inRow = known.every((n, i) => n === i + 1);
  const which = known.length ? `The material's pictures are numbered ${known.length === 1 ? known[0] : inRow ? `1 to ${known.length}` : known.join(", ")}.` : "The material has no pictures, so draw instead.";
  const out: FrameIssue[] = [];
  for (const { n } of imgs) {
    if (Number.isNaN(n)) out.push(issue(`An <img> needs data-picture="…" with the number of one of the material's pictures. ${which}`));
    else if (!known.includes(n)) out.push(issue(`Picture ${n} isn't one of the material's pictures. ${which}`));
  }
  if (imgs.length > 1) out.push(issue("The slide shows more than one picture. Keep the one that shows its idea best."));
  return out;
}

function swap(html: string, pictures: DocPicture[], src: (p: DocPicture) => string | null): string {
  if (!pictures.length) return html;
  return html.replace(IMG, (tag) => {
    const p = pictures.find((x) => x.n === Number(NUMBER.exec(tag)?.[1]));
    const to = p && src(p);
    if (!p || !to) return tag;
    return tag.replace(SRC, "").replace(SIZE, "").replace(/^<img/i, `<img src="${to}" width="${p.width}" height="${p.height}"`);
  });
}

/** For the render: each picture's bytes in a data: URL. Only the pictures the slide names are fetched. */
export async function showPictures(html: string, pictures: DocPicture[]): Promise<string> {
  const named = new Set(numbered(html).map((i) => i.n));
  const bytes = new Map(await Promise.all(pictures.filter((p) => named.has(p.n)).map(async (p) => [p.n, await assetBytes(p.url)] as const)));
  return swap(html, pictures, (p) => {
    const b = bytes.get(p.n);
    return b ? `data:image/webp;base64,${b.toString("base64")}` : null;
  });
}

/** For the slide that is kept: each picture by its own address. */
export const keepPictures = (html: string, pictures: DocPicture[]) => swap(html, pictures, (p) => p.url);
