// The material's pictures on a map slide (lib/roadmap/document.ts). The model writes <img data-picture="2" alt="…"> with no
// address. A made slide is rendered in a frame that lets pictures in only as data: URLs, so for the render each picture
// gets its bytes in a data: URL; the finished snapshot then gets the picture's own address back (/api/assets/…), which is
// how the import and the student's frame load the pictures of any uploaded slide.
import fs from "node:fs";
import { findAsset } from "../ingest/files";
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
  const which = known.length ? `The material's pictures are numbered ${known.length === 1 ? "1" : `1 to ${known.length}`}.` : "The material has no pictures, so draw instead.";
  const out: FrameIssue[] = [];
  for (const { n } of imgs) {
    if (Number.isNaN(n)) out.push(issue(`An <img> needs data-picture="…" with the number of one of the material's pictures. ${which}`));
    else if (!known.includes(n)) out.push(issue(`Picture ${n} isn't one of the material's pictures. ${which}`));
  }
  if (imgs.length > 1) out.push(issue("The slide shows more than one picture. Keep the one that shows its idea best."));
  return out;
}

const bytesOf = (url: string): Buffer | null => {
  const [, courseId, name] = /^\/api\/assets\/([^/]+)\/([^/]+)$/.exec(url) ?? [];
  const asset = name ? findAsset(courseId, name) : null;
  return asset ? fs.readFileSync(asset.file) : null;
};

function swap(html: string, pictures: DocPicture[], src: (p: DocPicture) => string | null): string {
  if (!pictures.length) return html;
  return html.replace(IMG, (tag) => {
    const p = pictures.find((x) => x.n === Number(NUMBER.exec(tag)?.[1]));
    const to = p && src(p);
    if (!p || !to) return tag;
    return tag.replace(SRC, "").replace(SIZE, "").replace(/^<img/i, `<img src="${to}" width="${p.width}" height="${p.height}"`);
  });
}

/** For the render: each picture's bytes in a data: URL. */
export function showPictures(html: string, pictures: DocPicture[]): string {
  return swap(html, pictures, (p) => {
    const bytes = bytesOf(p.url);
    return bytes && `data:image/webp;base64,${bytes.toString("base64")}`;
  });
}

/** For the slide that is kept: each picture by its own address. */
export const keepPictures = (html: string, pictures: DocPicture[]) => swap(html, pictures, (p) => p.url);
