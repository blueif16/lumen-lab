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

/** Icons, logos, buttons, tracking pixels, small renditions and a site's standard share picture, by the words in their address. */
const NOT_A_PICTURE = /(^|[/_.-])(logo|logos|icon|icons|favicon|sprite|sprites|avatar|badge|emoji|spinner|loading|placeholder|blank|pixel|spacer|1x1|btn|button|small|thumbnail|opengraph|share|social|socialmedia)([/_.-]|$)/i;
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
 * The good pictures, best first: those on a page whose alt text (or file name) says what was searched for, then the pages' own
 * pictures (their og:image), each in the search's order. Pure, for the tests.
 */
export function rankPictures(query: string, results: WebResult[]): Picked[] {
  const out: Picked[] = [];
  for (const r of results) {
    const title = wordsOf(r.title).join(" ");
    for (const p of r.images) {
      // An alt that only repeats the page's title (a header picture's) says nothing about what the picture shows.
      const alt = wordsOf(p.alt).join(" ") === title ? "" : p.alt;
      if (usable(p.url) && altMatches(query, alt || nameOf(p.url))) {
        out.push({ url: p.url, link: r.url, why: alt ? `alt "${alt.slice(0, 80)}"` : `file name "${nameOf(p.url).slice(0, 80)}"` });
      }
    }
  }
  for (const r of results) {
    if (r.image && usable(r.image)) out.push({ url: r.image, link: r.url, why: `the page's own picture ("${r.title.slice(0, 80)}")` });
  }
  return out.filter((p, i) => out.findIndex((q) => q.url === p.url) === i);
}

/** How many of the best a search checks, and how long each may take. */
const CHECK = 5;
const CHECK_MS = 4_000;
/** A host we never ask: a name for this machine or its network, or a bare address. */
const PRIVATE_HOST = /^(localhost|.*\.(local|internal|localhost|lan|home|corp)|\d+(\.\d+){3}|\[.*\])$/i;

/**
 * Whether the address answers with a picture, as the browser will ask for it (no referrer). A search result can point at a
 * dead mirror or a page that blocks others' use. Only the answer's status and type are read, never its body; https only,
 * no bare addresses or local names, and every redirect is checked the same way.
 */
export async function loads(url: string): Promise<boolean> {
  try {
    for (let hop = 0; hop < 4; hop++) {
      const u = new URL(url);
      if (u.protocol !== "https:" || PRIVATE_HOST.test(u.hostname)) return false;
      const res = await fetch(u, { headers: { accept: "image/*", "user-agent": "Mozilla/5.0 (compatible; LearnEase/0.1)" }, redirect: "manual", signal: AbortSignal.timeout(CHECK_MS) });
      await res.body?.cancel().catch(() => {});
      const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!next) return res.ok && /^image\//i.test(res.headers.get("content-type") ?? "");
      url = new URL(next, u).toString();
    }
  } catch {
    // Didn't answer in time, or not at all.
  }
  return false;
}

/** Searches the web for a picture of `query`: the best one that loads. Throws an ImageError with one line he can act on. */
export async function findOnWeb(query: string): Promise<Picked & { results: WebResult[]; tried: (Picked & { loads: boolean })[] }> {
  let results: WebResult[];
  try {
    results = await webSearch(query, { images: PER_PAGE, results: PAGES });
  } catch (e) {
    if (e instanceof WebSearchError) throw new ImageError(e.code === "config" ? "config" : "fetch", e.message);
    throw e;
  }
  const best = rankPictures(query, results).slice(0, CHECK);
  const tried = await Promise.all(best.map(async (p) => ({ ...p, loads: await loads(p.url) })));
  const pick = tried.find((p) => p.loads);
  if (!pick) {
    const why = best.length ? `${best.length} found, none loaded` : `${results.length} pages, no usable picture`;
    throw new ImageError("no_match", `No picture found on the web for "${query}" (${why}). Try other words, give the picture's address as url, or generate it.`);
  }
  return { url: pick.url, link: pick.link, why: pick.why, results, tried };
}
