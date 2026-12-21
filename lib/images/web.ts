// A web picture from a search (docs/design/widgets.md, "Images"): the web search (lib/web/search.ts) gives pages with their
// pictures, and the first good one is taken. The browser shows it from its own address; we keep no copy.
import { webSearch, WebSearchError, type WebResult } from "../web/search";
import { ImageError } from "./service";

/** Pages a search looks at, and pictures from each. */
const PAGES = 5;
const PER_PAGE = 10;

/** Words that say nothing about what a picture shows. */
const FILLER = new Set(["the", "of", "in", "on", "at", "an", "and", "or", "with", "from", "to", "for", "by", "its", "as", "a", "photo", "image", "picture"]);
export const wordsOf = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^\p{L}\p{N}]+/u)
  .filter((w) => w.length > 1 && !FILLER.has(w));

/** The same word in another form: "valve" and "valves", "mitochondria" and "mitochondrion", "robot" and "robotic". */
const sameWord = (a: string, b: string) => {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return l.startsWith(s.length < 6 ? s : s.slice(0, 6));
};

/** Whether an alt text names at least half of what was searched for. */
export function altMatches(query: string, alt: string): boolean {
  const q = [...new Set(wordsOf(query))];
  const a = wordsOf(alt);
  if (!q.length || !a.length) return false;
  return q.filter((w) => a.some((x) => sameWord(w, x))).length >= Math.ceil(q.length / 2);
}

/** Icons, logos, buttons, tracking pixels and a site's standard share picture, by the words in their address. */
const NOT_A_PICTURE = /(^|[/_.-])(logo|logos|icon|icons|favicon|sprite|sprites|avatar|badge|emoji|spinner|loading|placeholder|blank|pixel|spacer|1x1|btn|button|opengraph|share|social|socialmedia)([/_.-]|$)/i;
/** A picture's address that can be shown on the board: https, not an icon or a small thumbnail by what its address says. */
export function usable(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "https:") return false;
  const path = decodeURIComponent(u.pathname).toLowerCase();
  if (/\.(svg|ico)$/.test(path) || NOT_A_PICTURE.test(path)) return false;
  // Sizes in the address: Wikimedia's "120px-", "-150x150." and "_130x235_", "?w=100".
  const sides = [/\/(\d+)px-/.exec(path)?.[1], u.searchParams.get("w"), u.searchParams.get("width")].filter((n) => n && /^\d+$/.test(n)).map(Number);
  const box = /[-_](\d+)x(\d+)(?=[._-]|$)/.exec(path);
  if (box) sides.push(Math.max(Number(box[1]), Number(box[2])));
  return !sides.some((n) => n < 300);
}

/** The words of a picture's file name, for when the page gives it no alt text. */
const nameOf = (url: string) => { try { return decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "").replace(/\.[a-z0-9]+$/i, ""); } catch { return ""; } };

export interface Picked { url: string; link: string; why: string }

/**
 * The first good picture: one on a page whose alt text (or file name) says what was searched for, else a page's own picture
 * (its og:image), in the search's order. Pure, for the tests.
 */
export function pickPicture(query: string, results: WebResult[]): Picked | null {
  for (const r of results) {
    const hit = r.images.find((p) => usable(p.url) && altMatches(query, p.alt || nameOf(p.url)));
    if (hit) return { url: hit.url, link: r.url, why: hit.alt ? `alt "${hit.alt.slice(0, 80)}"` : `file name "${nameOf(hit.url).slice(0, 80)}"` };
  }
  for (const r of results) {
    if (r.image && usable(r.image)) return { url: r.image, link: r.url, why: `the page's own picture ("${r.title.slice(0, 80)}")` };
  }
  return null;
}

/** Searches the web for a picture of `query`. Throws an ImageError with one line he can act on. */
export async function findOnWeb(query: string): Promise<Picked & { results: WebResult[] }> {
  let results: WebResult[];
  try {
    results = await webSearch(query, { images: PER_PAGE, results: PAGES });
  } catch (e) {
    if (e instanceof WebSearchError) throw new ImageError(e.code === "config" ? "config" : "fetch", e.message);
    throw e;
  }
  const pick = pickPicture(query, results);
  if (!pick) throw new ImageError("no_match", `No picture found on the web for "${query}" (${results.length} pages). Try other words, give the picture's address as url, or generate it.`);
  return { ...pick, results };
}
