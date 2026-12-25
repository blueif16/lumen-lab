// How the words of a document are searched. Postgres reads words with one of its text search configurations, which knows a
// language's endings and its small words ("heated" finds "heating", "the" finds nothing). Which one fits is told from the
// text itself, by whose small words it uses, among those this server has.
//
// Chinese, Japanese and Thai put no spaces between words, and Postgres would take a whole sentence for one. Their
// characters are given to it in overlapping pairs, for the document and for the question alike, which finds any word of
// two characters or more without knowing the language.
import { sql } from "drizzle-orm";
import { db, type Executor } from "../db";

const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]+/gu;

/** The text with its unspaced runs as pairs: "光合作用" → "光合 合作 作用". Everything else stays as it is. */
export const paired = (text: string) => text.replace(UNSPACED, (run) => {
  const chars = [...run];
  return ` ${chars.length < 2 ? run : chars.slice(1).map((c, i) => chars[i] + c).join(" ")} `;
});

/** Scripts that only one of Postgres's languages is written in. */
const BY_SCRIPT: [RegExp, string][] = [
  [/\p{Script=Greek}/gu, "greek"], [/\p{Script=Arabic}/gu, "arabic"], [/\p{Script=Devanagari}/gu, "hindi"], [/\p{Script=Armenian}/gu, "armenian"], [/\p{Script=Tamil}/gu, "tamil"],
];
/** Of the running words of a text in a language, at least this share are its small words. English has about 45%. */
const ENOUGH = 0.15;

/** The text search configuration for a text: "english", "german", …, or "simple" (words as they are written). */
export async function languageOf(text: string, x: Executor = db): Promise<string> {
  // From the middle, where a document is in its own language: the start is often a cover or an abstract in English.
  const from = Math.max(0, Math.floor(text.length / 2) - 10_000);
  const sample = text.slice(from, from + 20_000);
  const letters = sample.match(/\p{L}/gu)?.length ?? 0;
  if (!letters || (sample.match(UNSPACED)?.join("").length ?? 0) > 0.2 * letters) return "simple";
  const have = async (name: string) => (await x.execute<{ n: number }>(sql`select count(*)::int as n from pg_ts_config where cfgname = ${name}`)).rows[0].n > 0;
  for (const [script, name] of BY_SCRIPT) if ((sample.match(script)?.length ?? 0) > 0.5 * letters) return (await have(name)) ? name : "simple";
  const counts = new Map<string, number>();
  for (const w of sample.toLowerCase().match(/\p{L}+/gu) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);
  const all = [...counts.values()].reduce((a, b) => a + b, 0);
  if (all < 5) return "simple";
  const { rows } = await x.execute<{ name: string; small: number }>(sql`
    select c.cfgname as name, coalesce(sum(w.n) filter (where ts_lexize(d.dictname::text::regdictionary, w.word) = '{}'), 0)::int as small
    from pg_ts_config c join pg_ts_dict d on d.dictname = c.cfgname || '_stem',
      jsonb_to_recordset(${JSON.stringify([...counts].map(([word, n]) => ({ word, n })))}::jsonb) as w(word text, n int)
    group by c.cfgname order by small desc, name limit 1`);
  return rows[0] && rows[0].small >= ENOUGH * all ? rows[0].name : "simple";
}
