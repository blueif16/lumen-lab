// Pictures from Wikimedia Commons (docs/design/widgets.md, "Images"). He writes a search; we search Commons' files, keep only
// openly licensed pictures (public domain, CC0, CC BY, CC BY-SA), pick the best match and keep its author, licence and page.
// The server only ever fetches from Commons: the API, and the picture from Wikimedia's own upload hosts.
import { ImageError, imageDeps } from "./service";
import type { Credit } from "./schema";

const API = "https://commons.wikimedia.org/w/api.php";
/** Wikimedia asks for a User-Agent that says who we are; the owner can add a contact with WIKIPEDIA_USER_AGENT, as for the maps. */
const AGENT = process.env.WIKIPEDIA_USER_AGENT || "LearnEase/0.1 (pictures for lessons, from Wikimedia Commons)";
/**
 * Commons' answers that mean "later". Measured Dec 20 from this machine: about half of all searches, one at a time and three
 * seconds apart, came back "cirrussearch-too-busy-error", with either User-Agent, so a search is tried a few times.
 */
const BUSY = /too-busy|ratelimited|maxlag/;
const TRIES = 5;
const WAITS_MS = [1_500, 3_000, 5_000, 6_000];
const PICTURE_HOSTS = new Set(["upload.wikimedia.org", "thumb.wikimedia.org"]);
/** How many files a search looks at. */
const RESULTS = 20;
/** Wide enough for a full-width board picture (1200 board px, sharper on a dense screen). */
export const THUMB_WIDTH = 1600;
const MIN_LONG_SIDE = 480;
const MIN_SHORT_SIDE = 240;
const MAX_RATIO = 3;
const MAX_BYTES = 20 * 1024 * 1024;
const PICTURE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/tiff", "image/svg+xml"]);

/** The licences we show. Commons' own codes (extmetadata `License`) first, its short names as the fallback. */
export function openLicence(code: string, short: string): boolean {
  const c = code.trim().toLowerCase();
  if (c === "pd" || c === "cc0" || /^cc-by(-sa)?-\d/.test(c)) return true;
  if (c) return false;
  return /^(public domain|cc0|cc by(-sa)? \d)/i.test(short.trim());
}

/** Commons' metadata is HTML: the text of it, without what is hidden, in one line. */
export function plainText(html: string, max = 200): string {
  const text = html
    .replace(/<span[^>]*display:\s*none[^>]*>[\s\S]*?<\/span>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

interface Meta { value?: unknown }
export interface CommonsPage {
  title?: string;
  index?: number;
  imageinfo?: {
    url?: string; thumburl?: string; descriptionurl?: string; mime?: string; width?: number; height?: number;
    extmetadata?: Record<string, Meta>;
  }[];
}

/** What a search returned, and what became of each file: for the record, and for the report. */
export interface Candidate {
  file: string;
  rank: number;
  licence: string;
  width: number;
  height: number;
  kept: boolean;
  /** Why it was dropped, or its score when kept. */
  why: string;
  score: number;
}
type Judged = Candidate & { url?: string; credit?: Credit };

export interface Found { bytes: Buffer; credit: Credit; candidates: Candidate[] }

const metaOf = (m: Record<string, Meta> | undefined, k: string) => (typeof m?.[k]?.value === "string" ? (m[k].value as string) : "");
/** Words that say nothing about what a picture shows. */
const FILLER = new Set(["the", "of", "in", "on", "at", "an", "and", "or", "with", "from", "to", "for", "by", "its", "as"]);
const words = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^\p{L}\p{N}]+/u)
  .filter((w) => w.length > 1 && !FILLER.has(w));

/** How well a file matches the search: its name counts most, then its description, then Commons' own order. */
function scoreOf(query: string, file: string, description: string, rank: number): number {
  const q = [...new Set(words(query))];
  const order = 1 - rank / RESULTS;
  if (!q.length) return order;
  const name = new Set(words(file.replace(/\.[a-z0-9]+$/i, "")));
  const desc = new Set(words(description));
  const inName = q.filter((w) => name.has(w)).length / q.length;
  const inDesc = q.filter((w) => desc.has(w)).length / q.length;
  return Math.round((2 * inName + inDesc + order) * 1000) / 1000;
}

/** Sorts what a search returned into kept and dropped, the best first. Pure, for the tests. */
export function judge(query: string, pages: CommonsPage[]): Judged[] {
  const out = pages.map((p, i): Judged => {
    const info = p.imageinfo?.[0];
    const m = info?.extmetadata;
    const file = (p.title ?? "").replace(/^File:/, "");
    const rank = (p.index ?? i + 1) - 1;
    const licence = metaOf(m, "LicenseShortName") || metaOf(m, "License") || "unknown";
    const width = info?.width ?? 0, height = info?.height ?? 0;
    const base = { file, rank, licence, width, height, kept: false, score: 0 };
    if (!info) return { ...base, why: "no file information" };
    if (!PICTURE_TYPES.has(info.mime ?? "")) return { ...base, why: `not a picture (${info.mime ?? "unknown type"})` };
    if (!openLicence(metaOf(m, "License"), metaOf(m, "LicenseShortName"))) return { ...base, why: `licence not open enough (${licence})` };
    if (Math.max(width, height) < MIN_LONG_SIDE || Math.min(width, height) < MIN_SHORT_SIDE) return { ...base, why: `too small (${width}×${height})` };
    if (Math.max(width, height) / Math.max(1, Math.min(width, height)) > MAX_RATIO) return { ...base, why: `too long and thin (${width}×${height})` };
    const url = info.thumburl || info.url;
    const page = info.descriptionurl;
    if (!url || !page || !/^https:\/\/commons\.wikimedia\.org\//.test(page)) return { ...base, why: "no picture or page link" };
    const score = scoreOf(query, file, plainText(`${metaOf(m, "ImageDescription")} ${metaOf(m, "ObjectName")}`, 2000), rank);
    const licenceUrl = /^https?:\/\//.test(metaOf(m, "LicenseUrl")) ? metaOf(m, "LicenseUrl").replace(/^http:/, "https:").slice(0, 300) : null;
    return {
      ...base, kept: true, why: `score ${score}`, score, url,
      credit: { author: plainText(metaOf(m, "Artist")) || "Unknown author", licence: licence.slice(0, 60), licenceUrl, page: page.slice(0, 400), file: file.slice(0, 240) },
    };
  });
  return out.sort((a, b) => Number(b.kept) - Number(a.kept) || b.score - a.score || a.rank - b.rank);
}

/** The API's search, files only (namespace 6), with each file's picture link at THUMB_WIDTH and its licence and author. */
export function searchUrl(query: string): string {
  const p = new URLSearchParams({
    action: "query", format: "json", formatversion: "2", generator: "search", gsrsearch: query, gsrnamespace: "6",
    gsrlimit: String(RESULTS), prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: String(THUMB_WIDTH),
    iiextmetadatafilter: "License|LicenseShortName|LicenseUrl|Artist|ImageDescription|ObjectName",
  });
  return `${API}?${p}`;
}

/** Only Commons' API and Wikimedia's picture hosts, and redirects are followed by hand so every hop is checked too. */
async function get(url: string, accept: string): Promise<Response> {
  for (let hop = 0; hop < 3; hop++) {
    const u = new URL(url);
    const ok = u.protocol === "https:" && ((u.origin + u.pathname) === API || PICTURE_HOSTS.has(u.hostname));
    if (!ok) throw new ImageError("fetch", `Not a Commons address: ${u.hostname}`);
    const res = await imageDeps.fetch(url, { headers: { "user-agent": AGENT, accept }, redirect: "manual", signal: AbortSignal.timeout(30_000) })
      .catch(() => null);
    if (!res) throw new ImageError("fetch", "Wikimedia Commons didn't answer.");
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!next) return res;
    url = new URL(next, url).toString();
  }
  throw new ImageError("fetch", "Wikimedia Commons redirected too many times.");
}

const strip = ({ file, rank, licence, width, height, kept, why, score }: Candidate): Candidate => ({ file, rank, licence, width, height, kept, why, score });

/** An ImageError that also carries what the search returned, for the record. */
export class SearchError extends ImageError {
  constructor(code: ImageError["code"], message: string, public candidates: Candidate[]) {
    super(code, message);
  }
}

interface SearchAnswer { query?: { pages?: CommonsPage[] }; error?: { code?: string; info?: string } }

/** The search's answer. An error from the API is an error, never "nothing found"; a busy search is tried again. */
async function search(query: string): Promise<SearchAnswer> {
  let last = "";
  for (let i = 0; i < TRIES; i++) {
    if (i) await imageDeps.sleep(WAITS_MS[i - 1] + Math.floor(Math.random() * 500));
    const res = await get(searchUrl(query), "application/json");
    if (res.status === 429 || res.status === 503) {
      last = `HTTP ${res.status}`;
      await res.body?.cancel().catch(() => {});
      continue;
    }
    if (!res.ok) throw new ImageError("fetch", `Wikimedia Commons answered ${res.status}.`);
    const body = (await res.json()) as SearchAnswer;
    if (!body.error) return body;
    last = body.error.code ?? "error";
    if (!BUSY.test(last)) throw new ImageError("fetch", `Wikimedia Commons' search failed: ${last}.`);
  }
  throw new ImageError("fetch", `Wikimedia Commons' search is busy (${last}); try again in a moment.`);
}

/** Searches Commons and downloads the best openly licensed picture. */
export async function findOnCommons(query: string, onStage?: (stage: "searching" | "downloading") => void): Promise<Found> {
  onStage?.("searching");
  const body = await search(query);
  const ranked = judge(query, body.query?.pages ?? []);
  const candidates = ranked.map(strip);
  const kept = ranked.filter((c): c is Judged & { url: string; credit: Credit } => c.kept && !!c.url && !!c.credit);
  if (!kept.length) {
    const why = ranked.length ? `${ranked.length} found, none openly licensed and large enough` : "nothing found";
    throw new SearchError("no_match", `No usable picture on Wikimedia Commons for "${query}" (${why}). Try other words, or a generated picture.`, candidates);
  }
  onStage?.("downloading");
  // The best first; if its download fails, the next one.
  for (const pick of kept.slice(0, 3)) {
    const pic = await get(pick.url, "image/*").catch(() => null);
    if (!pic?.ok) continue;
    const bytes = Buffer.from(await pic.arrayBuffer());
    if (bytes.length > MAX_BYTES) continue;
    return { bytes, credit: pick.credit, candidates: candidates.map((c) => (c.file === pick.credit.file ? { ...c, why: `${c.why}, picked` } : c)) };
  }
  throw new SearchError("fetch", "The pictures Commons found couldn't be downloaded.", candidates);
}
