// Material for a course map: Wikipedia articles found for the topic, as plain text. Wikipedia's public API needs no key and
// no model. Only the searches the brief wrote are sent there, never anything about the student.
//
// Wikimedia's limits (mediawiki.org/wiki/Wikimedia_APIs/Rate_limits, read Dec 17, 2026): 10 requests a minute for a client
// that names no contact in its User-Agent, 200 for one that does, at most 3 at once, and Retry-After to be respected. So a
// map costs few requests: one per search, which brings the introductions of its best results, then the whole text of the
// two best articles. Five at most.
import type { Article } from "./records";

/** Articles found per map. The plan then says which of them it used, and only those are kept. */
const MAX_ARTICLES = 6;
/** Articles read in full. The others bring their introduction. */
const IN_FULL = 2;
/** Characters per article, the first one more: it is usually the topic itself. */
const FIRST_CHARS = 9_000;
const OTHER_CHARS = 5_000;
const RESULTS_PER_SEARCH = 3;
const TIMEOUT_MS = 8_000;
/** Longest wait for a 429 to pass. Planning runs in the background, so it can wait this long. */
const MAX_WAIT_S = 30;
/**
 * Wikimedia asks for a name and a way to reach whoever runs the client, and gives such a client 20 times as many requests.
 * Whose contact that is, is the owner's decision: set WIKIPEDIA_USER_AGENT, such as "LearnEase/0.1 (https://…; you@…)".
 */
const AGENT = process.env.WIKIPEDIA_USER_AGENT || "course-map-builder/0.1";
const AT_ONCE = 2;

/** Parts of an article that are lists of other places to read, not the subject. */
const NOT_CONTENT = /^(see also|references|notes|external links|further reading|bibliography|sources|citations|footnotes|explanatory notes|works cited|gallery|literature|einzelnachweise|weblinks|literatur|siehe auch|références|liens externes|notes et références|voir aussi|referencias|enlaces externos|véase también|参考文献|外部链接|参见|注释)$/i;

const host = (lang: string) => `https://${/^[a-z]{2,3}(-[a-z]+)?$/.test(lang) ? lang : "en"}.wikipedia.org`;

const g = globalThis as unknown as { __learneaseWiki?: { out: number; line: (() => void)[] } };
const turns = (g.__learneaseWiki ??= { out: 0, line: [] });
async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (turns.out >= AT_ONCE) await new Promise<void>((go) => turns.line.push(go));
  else turns.out++;
  try {
    return await work();
  } finally {
    const next = turns.line.shift();
    if (next) next(); else turns.out--;
  }
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((done, fail) => {
  const timer = setTimeout(done, ms);
  signal?.addEventListener("abort", () => { clearTimeout(timer); fail(new Error("stopped")); }, { once: true });
});

async function api(lang: string, params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  const url = `${host(lang)}/w/api.php?${new URLSearchParams({ ...params, format: "json", formatversion: "2" })}`;
  for (let attempt = 0; ; attempt++) {
    const res = await turn(() => {
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      return fetch(url, { headers: { "user-agent": AGENT, accept: "application/json" }, signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
    });
    if (res.ok) return res.json();
    if ((res.status !== 429 && res.status !== 503) || attempt >= 2) throw new Error(`Wikipedia answered ${res.status}`);
    const wait = Math.min(MAX_WAIT_S, Number(res.headers.get("retry-after")) || 5 * 2 ** attempt);
    console.warn(`[maps] Wikipedia answered ${res.status}, trying again in ${wait} s`);
    await res.body?.cancel().catch(() => {});
    await sleep(wait * 1000, signal);
  }
}

interface Page {
  title: string;
  index?: number;
  extract?: string;
  fullurl?: string;
  missing?: boolean;
  pageprops?: { disambiguation?: string };
}

const pagesOf = (data: unknown) => ((data as { query?: { pages?: Page[] } }).query?.pages ?? []).filter((p) => !p.missing && p.pageprops?.disambiguation === undefined);
const urlOf = (lang: string, p: Page) => p.fullurl ?? `${host(lang)}/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`;
const COMMON = { action: "query", prop: "extracts|info|pageprops", ppprop: "disambiguation", inprop: "url", explaintext: "1", redirects: "1" };

/** The best results of one search, each with its introduction, in the order Wikipedia ranks them. */
async function searchIntros(lang: string, query: string, signal?: AbortSignal): Promise<Page[]> {
  const data = await api(lang, { ...COMMON, generator: "search", gsrsearch: query, gsrlimit: String(RESULTS_PER_SEARCH), gsrnamespace: "0", exintro: "1", exlimit: "max" }, signal);
  return pagesOf(data).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

async function fullText(lang: string, title: string, signal?: AbortSignal): Promise<string | null> {
  const data = await api(lang, { ...COMMON, exsectionformat: "wiki", titles: title }, signal);
  return pagesOf(data)[0]?.extract ?? null;
}

/** Drops the reading lists and empty headings, then cuts at the end of a paragraph. */
export function cutArticle(extract: string, max: number): string {
  const parts = extract.split(/^(={2,}\s*.+?\s*={2,})\s*$/m);
  let out = parts[0].trim();
  for (let i = 1; i < parts.length; i += 2) {
    const heading = parts[i].replace(/=/g, "").trim();
    const body = (parts[i + 1] ?? "").trim();
    if (NOT_CONTENT.test(heading)) {
      // Everything under it at a deeper level goes too, up to the next heading of its own level.
      const level = /^=+/.exec(parts[i])![0].length;
      while (i + 2 < parts.length && /^=+/.exec(parts[i + 2])![0].length > level) i += 2;
      continue;
    }
    if (body) out += `\n\n${parts[i].trim()}\n${body}`;
  }
  out = out.replace(/\n{3,}/g, "\n\n");
  if (out.length <= max) return out;
  const cut = out.slice(0, max);
  const end = Math.max(cut.lastIndexOf("\n\n"), cut.lastIndexOf(". "));
  return `${cut.slice(0, end > max * 0.6 ? end + 1 : max).trim()}\n[…]`;
}

/**
 * Up to six articles for the searches, most relevant first: the best result of each search, then the second of each. Some
 * will be off the topic (a film of the same name): the plan leaves those out. Never throws: an empty list means nothing
 * could be found, and the plan is then made without material.
 */
export async function findMaterial(searches: string[], lang: string, signal?: AbortSignal): Promise<Article[]> {
  const run = async (l: string) => {
    const lists = await Promise.all(searches.slice(0, 3).map((q) => searchIntros(l, q, signal).catch((e) => {
      console.warn(`[maps] Wikipedia search failed: ${(e as Error).message}`);
      return [] as Page[];
    })));
    const order: Page[] = [];
    for (let rank = 0; rank < RESULTS_PER_SEARCH; rank++) for (const list of lists) if (list[rank] && !order.some((p) => p.title === list[rank].title)) order.push(list[rank]);
    const chosen = order.filter((p) => (p.extract ?? "").trim().length >= 150).slice(0, MAX_ARTICLES);
    const texts = await Promise.all(chosen.map((p, i) => i < IN_FULL ? fullText(l, p.title, signal).catch((e) => {
      console.warn(`[maps] Wikipedia article "${p.title}" couldn't be read, so only its introduction is used: ${(e as Error).message}`);
      return null;
    }) : null));
    return chosen.map((p, i) => ({ title: p.title, url: urlOf(l, p), text: cutArticle(texts[i] ?? p.extract!, i === 0 ? FIRST_CHARS : OTHER_CHARS) }));
  };
  const found = await run(lang);
  return found.length || lang === "en" ? found : run("en");
}
