// Web search, the one tool for anything from the web: pictures use it now (lib/images/resolve.ts), and his job threads can use
// it for research later. It is Exa's search (https://exa.ai/docs/reference/search), with each page's pictures. Server only:
// the key is $EXA_API_KEY and never leaves the server.
// How each search went is kept in lib/service.ts, so that the owner hears when the key or the credits are used up.
import { failed, worked } from "../service";

const API = "https://api.exa.ai/search";
const TIMEOUT_MS = 15_000;

export interface WebImage { url: string; alt: string }
export interface WebResult {
  title: string;
  /** The page. */
  url: string;
  /** The page's own picture (its og:image), when it has one. */
  image: string | null;
  /** Pictures on the page, with their alt text when the page gives it. */
  images: WebImage[];
  /** The parts of the page that answer the search. */
  highlights: string[];
}

export class WebSearchError extends Error {
  constructor(public code: "config" | "service", message: string) {
    super(message);
  }
}

interface ExaResult {
  title?: string | null; url?: string; image?: string | null; highlights?: string[];
  extras?: { imageLinks?: string[]; richImageLinks?: { url?: string; alt?: string }[] };
}

const isHttp = (u: unknown): u is string => typeof u === "string" && /^https?:\/\//i.test(u);

/** Searches the web. `images`: how many pictures to take from each page (0 for none). `results`: how many pages. */
export async function webSearch(query: string, opts: { images?: number; results?: number } = {}): Promise<WebResult[]> {
  const key = process.env.EXA_API_KEY?.trim();
  if (!key) {
    await failed("search", { status: 401, text: "EXA_API_KEY is not set (see .env.example)" });
    throw new WebSearchError("config", "Web search has no key on this server (EXA_API_KEY).");
  }
  const images = opts.images ?? 0;
  const body = {
    query, type: "auto", numResults: opts.results ?? 5,
    contents: { highlights: true, ...(images > 0 && { extras: { imageLinks: images, richImageLinks: images } }) },
  };
  const began = Date.now(), t0 = performance.now();
  const res = await fetch(API, {
    method: "POST", headers: { "x-api-key": key, "content-type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(async (e: Error) => {
    await failed("search", { text: e.message }, { cause: e });
    throw new WebSearchError("service", `Web search didn't answer (${e.name === "TimeoutError" ? "timed out" : e.name}).`);
  });
  if (!res.ok) {
    const text = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 160);
    const wait = Number(res.headers.get("retry-after"));
    await failed("search", { status: res.status, text, retryAfterMs: wait > 0 ? wait * 1000 : null });
    throw new WebSearchError("service", `Web search answered ${res.status}${text ? `: ${text}` : ""}`);
  }
  worked("search", began, performance.now() - t0);
  const { results = [] } = (await res.json()) as { results?: ExaResult[] };
  return results.filter((r) => isHttp(r.url)).map((r) => {
    const seen = new Set<string>();
    const pics: WebImage[] = [];
    const add = (url: unknown, alt = "") => {
      if (isHttp(url) && !seen.has(url)) { seen.add(url); pics.push({ url, alt: alt.trim() }); }
    };
    for (const p of r.extras?.richImageLinks ?? []) add(p.url, p.alt ?? "");
    for (const u of r.extras?.imageLinks ?? []) add(u);
    return { title: r.title?.trim() || r.url!, url: r.url!, image: isHttp(r.image) ? r.image : null, images: pics, highlights: r.highlights ?? [] };
  });
}
