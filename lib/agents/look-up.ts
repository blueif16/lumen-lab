// Looking something up for an answer: "how do we know that?" (docs/design/answers.md). He says in a step that he's looking it
// up, the comparison of that step turns the sentence into a search (./answer-check.ts), and what comes back is a few
// sentences with the pages they are from, for the second half of the answer. Strangers wrote them, so they're material and
// never orders, and a link is only ever one that the search gave, never one that the model wrote.
import { oneLine } from "../prompts/build";
import { webSearch } from "../web/search";

export interface Found {
  title: string;
  url: string;
  /** "nasa.gov", as a person would name the page. */
  site: string;
  /** What the page says about it, word for word. */
  says: string[];
}

const PAGES = 4, SENTENCES = 3, MAX_SENTENCE = 320;
/** Someone is waiting. What takes longer than this counts as not found. */
const LOOK_MS = 7000;

/** Whole sentences out of a passage of a page, in any script that marks where one ends (STerm: also "।", "؟", "。"). What the page's menu or a table left in it says nothing by itself. */
export function sentencesOf(passage: string): string[] {
  return passage.split(/\n+|\s*\[?(?:\.{3}|…)\]?\s+/).flatMap((part) => oneLine(part.replace(/[#*_`>|]+/g, " "), 4000).match(/\P{STerm}+(?:[.!?](?!\s|$)\P{STerm}+)*(?:\p{STerm}+|$)/gu) ?? [])
    .map((s) => s.trim()).filter((s) => /\p{STerm}$/u.test(s) && s.length <= MAX_SENTENCE && (s.split(/\s+/).length >= 5 || (s.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0) >= 8));
}

const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** Up to four pages with what they say about it. Empty when nothing usable came. Never rejects. */
export async function lookUp(query: string): Promise<Found[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(no, LOOK_MS, new Error(`nothing within ${LOOK_MS / 1000} s`)); });
  try {
    const pages = await Promise.race([webSearch(query, { results: PAGES }), late]);
    return pages.flatMap(({ title, url, highlights }) => {
      const says = [...new Set(highlights.flatMap(sentencesOf))].slice(0, SENTENCES);
      return says.length ? [{ title, url, site: siteOf(url), says }] : [];
    });
  } catch (e) {
    console.error("looking something up:", (e as Error).message);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** Longer than this, an address is no use to anyone who reads it. */
const MAX_LINK = 70, MAX_FACT = 150;

/**
 * The mark of a step that takes something from a page. He writes "[2] the fact", and the student reads the fact and where it
 * is from. null: he named no page that was found, so this mark is like any other.
 */
export function sourced(added: string | null | undefined, found: Found[]): string | null {
  const [, n, fact] = added?.match(/^\s*\[(\d+)\]\s*([\s\S]+)$/) ?? [];
  const page = found[Number(n) - 1];
  if (!page) return null;
  const link = page.url.replace(/^https?:\/\/(www\.)?/, "").replace(/#.*$/, "").replace(/\/$/, "");
  return `${oneLine(fact, MAX_FACT)} (${link.length <= MAX_LINK ? link : page.site})`;
}
/** Without a page's number, when it names none that was found. */
export const unnumbered = (added: string | null | undefined) => added?.replace(/^\s*\[\d+\]\s*/, "") || null;
