// Material for a course map: Wikipedia articles found for the topic, as plain text. Wikipedia's public API needs no key and
// no model. Only the searches the brief wrote are sent there, never anything about the student.
import type { Article } from "./records";

/** Articles found per map. The plan then says which of them it used, and only those are kept. */
const MAX_ARTICLES = 6;
/** Characters per article, the first one more: it is usually the topic itself. */
const FIRST_CHARS = 9_000;
const OTHER_CHARS = 5_000;
const RESULTS_PER_SEARCH = 3;
const TIMEOUT_MS = 8_000;
/** Wikimedia asks for a name and a way to reach whoever runs the client. Who that is, is the owner's decision: set it here. */
const AGENT = process.env.WIKIPEDIA_USER_AGENT || "course-map-builder/0.1";
/** Wikimedia answers 429 to bursts, so only this many requests are out at once, from the whole server. */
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

async function api(lang: string, params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  const url = `${host(lang)}/w/api.php?${new URLSearchParams({ ...params, format: "json", formatversion: "2" })}`;
  for (let attempt = 0; ; attempt++) {
    const res = await turn(() => {
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      return fetch(url, { headers: { "user-agent": AGENT, accept: "application/json" }, signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
    });
    if (res.ok) return res.json();
    if (res.status !== 429 || attempt > 0) throw new Error(`Wikipedia answered ${res.status}`);
    const wait = Math.min(4, Number(res.headers.get("retry-after")) || 1.5);
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
}

async function searchTitles(lang: string, query: string, signal?: AbortSignal): Promise<string[]> {
  const data = await api(lang, { action: "query", list: "search", srsearch: query, srlimit: String(RESULTS_PER_SEARCH), srprop: "", srnamespace: "0" }, signal) as {
    query?: { search?: { title: string }[] };
  };
  return (data.query?.search ?? []).map((r) => r.title);
}

interface Page { title: string; extract?: string; fullurl?: string; missing?: boolean; pageprops?: { disambiguation?: string } }

async function readArticle(lang: string, title: string, max: number, signal?: AbortSignal): Promise<Article | null> {
  const data = await api(lang, {
    action: "query", prop: "extracts|info|pageprops", ppprop: "disambiguation", inprop: "url", explaintext: "1", exsectionformat: "wiki", redirects: "1", titles: title,
  }, signal) as { query?: { pages?: Page[] } };
  const page = data.query?.pages?.[0];
  if (!page || page.missing || page.pageprops?.disambiguation !== undefined || !page.extract) return null;
  const text = cutArticle(page.extract, max);
  if (text.length < 200) return null;
  return { title: page.title, url: page.fullurl ?? `${host(lang)}/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`, text };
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
 * Up to six articles for the searches, most relevant first: the best result of each search, then the second of each.
 * Some will be off the topic (a film of the same name): the plan leaves those out.
 * Never throws: an empty list means nothing could be found, and the plan is then made without material.
 */
export async function findMaterial(searches: string[], lang: string, signal?: AbortSignal): Promise<Article[]> {
  const run = async (l: string) => {
    const lists = await Promise.all(searches.slice(0, 3).map((q) => searchTitles(l, q, signal).catch((e) => {
      console.warn(`[maps] Wikipedia search failed: ${(e as Error).message}`);
      return [] as string[];
    })));
    const order: string[] = [];
    for (let rank = 0; rank < RESULTS_PER_SEARCH; rank++) for (const list of lists) if (list[rank] && !order.includes(list[rank])) order.push(list[rank]);
    // A few spare, for the ones that turn out to be lists of other pages.
    const tries = order.slice(0, MAX_ARTICLES + 2);
    const read = await Promise.all(tries.map((t, i) => readArticle(l, t, i === 0 ? FIRST_CHARS : OTHER_CHARS, signal).catch(() => null)));
    const seen = new Set<string>();
    return read.filter((a): a is Article => !!a && !seen.has(a.title) && !!seen.add(a.title)).slice(0, MAX_ARTICLES);
  };
  const found = await run(lang);
  return found.length || lang === "en" ? found : run("en");
}
