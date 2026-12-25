// The passages of a document that fit a question, with Postgres's own full text search and one query. What a word is worth
// is how rare it is in this document: in lecture notes on heat pumps "pump" says little and "refrigerant" much. A passage
// is as good as what the question's words found in it are worth together, words in its headings counting more.
import { sql } from "drizzle-orm";
import { db, type Executor } from "../db";
import type { Passage } from "./types";
import { paired } from "./words";

export interface Match extends Passage {
  /** What its words are worth together. */
  score: number;
  /** How much of what the question asks about it has, 0 to 1. */
  share: number;
}

const MOST_WORDS = 1_500;
/** Below this share of the question, a passage has a word in common with it and no more. */
const LEAST_SHARE = 0.3;

/** The best passages for `question`, best first. `near`: pages it is likely about, such as those a slide was made from. */
export async function findPassages(courseId: string, question: string, { limit = 6, near = [], leastShare = LEAST_SHARE }: { limit?: number; near?: number[]; leastShare?: number } = {}, x: Executor = db): Promise<Match[]> {
  const asked = paired(question).replace(/\s+/g, " ").trim().slice(0, MOST_WORDS);
  if (!asked) return [];
  const { rows } = await x.execute<{ n: number; page: number | null; page_end: number | null; section: string; level: number | null; text: string; kind: Passage["kind"]; score: number; share: number }>(sql`
    with own as materialized (select n, page, words, language from lumen.passages where course_id = ${courseId} and kind <> 'aside'),
      asked as (
        select a.lexeme, ('''' || replace(replace(a.lexeme, '\\', '\\\\'), '''', '''''') || '''')::tsquery as q
        from (select language from own limit 1) l, unnest(to_tsvector(l.language::regconfig, ${asked})) a
      ),
      hits as (select a.lexeme, o.n, o.page, ts_rank(o.words, a.q) as r from asked a join own o on o.words @@ a.q),
      worth as (
        select a.lexeme, ln(1 + (select count(*) from own)::float / greatest(1, (select count(*) from hits h where h.lexeme = a.lexeme))) as w from asked a
      ),
      best as (
        select h.n, sum(w.w * (0.5 + h.r)) * (case when h.page = any(${sql.param(`{${near.join(",")}}`)}::int[]) then 1.3 else 1 end) as score,
          sum(w.w) / (select sum(w) from worth) as share
        from hits h join worth w using (lexeme) group by h.n, h.page
      )
    select p.n, p.page, p.page_end, p.section, p.level, p.text, p.kind, b.score::float as score, b.share::float as share
    from best b join lumen.passages p on p.course_id = ${courseId} and p.n = b.n
    where b.share >= ${leastShare} order by b.score desc, p.n limit ${limit}`);
  return rows.map(({ page_end, ...p }) => ({ ...p, pageEnd: page_end }));
}
