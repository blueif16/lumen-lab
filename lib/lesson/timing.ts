// What he says out loud, word by word: our own text cut into words and sentences, and the moment each word is said, taken from
// what a recognizer heard in his recorded voice. The caption shows our words, never the recognizer's. Pure, so the server that
// makes the voice and the page that plays it cut the same text the same way.

/** Where each sentence of a text begins and ends. Together they cover the whole text, in order. */
export function sentencesOf(text: string): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?…]+["'”’)\]]*(?=\s)|[。！？]+["'”’」』）)]*/g)) {
    const end = m.index + m[0].length;
    if (text.slice(start, end).trim()) out.push([start, end]);
    start = end;
  }
  if (text.slice(start).trim()) out.push([start, text.length]);
  return out;
}

const WIDE = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}";
/** Chinese and Japanese have no spaces, so each of their characters is a word, with the punctuation after it. */
const WORD = new RegExp(`[${WIDE}][^\\s\\p{L}\\p{N}]*|[^\\s${WIDE}]+`, "gu");
const IS_WIDE = new RegExp(`[${WIDE}]`, "u");

export interface Token { from: number; to: number }
/** The words of a text, as places in it. Whatever is between them (spaces) isn't a word. */
export const tokensOf = (text: string): Token[] => [...text.matchAll(WORD)].map((m) => ({ from: m.index, to: m.index + m[0].length }));

/** One sentence of what he says: its words, counted in the whole text, and its own text. */
export interface Part { from: number; to: number; text: string }
/** The sentences of a text with their words. He's recorded one sentence at a time, and always goes on at the start of one. */
export function partsOf(text: string): Part[] {
  const tokens = tokensOf(text);
  return sentencesOf(text).flatMap(([start, end]) => {
    const from = tokens.findIndex((t) => t.from >= start);
    const to = tokens.findIndex((t) => t.from >= end);
    const last = to < 0 ? tokens.length : to;
    return from >= 0 && from < last ? [{ from, to: last, text: text.slice(start, end).trim() }] : [];
  });
}

/** The first word of the sentence that word `word` is in: where he goes on after he was cut off there. */
export function sentenceStart(text: string, word: number): number {
  const parts = partsOf(text);
  return parts.findLast((p) => p.from <= word)?.from ?? 0;
}

/** The text a voice reads: our words without the marks of Markdown or TeX, which nobody says out loud. A gap to fill ("The ___ makes
 *  bread rise") is a pause, or the sentence would sound as if nothing were missing. */
export const speakable = (text: string) => text.replace(/_{3,}/g, "…").replace(/[*_`#$\\]+/g, "").replace(/\s+/g, " ").trim();

/** A word as it sounds: small letters, no accents and no punctuation. "1,200" stays digits. */
export const plainWord = (word: string) => word.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/* ---------- when each word is said ---------- */

export interface Heard { word: string; start: number; end: number }
export interface Timed { start: number; end: number }

/** A word of Chinese or Japanese that the recognizer heard as one comes apart into its characters, with its time shared out. */
function piecesOf(heard: Heard[]): Heard[] {
  return heard.flatMap((h) => {
    const word = plainWord(h.word);
    if (!IS_WIDE.test(word) || [...word].length < 2) return [{ ...h, word }];
    const parts = word.match(new RegExp(`[${WIDE}]|[^${WIDE}]+`, "gu")) ?? [word];
    const total = parts.reduce((n, p) => n + p.length, 0);
    let at = h.start;
    return parts.map((p) => {
      const end = at + ((h.end - h.start) * p.length) / total;
      const piece = { word: p, start: at, end };
      at = end;
      return piece;
    });
  });
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** How much two words are the same one, from 0 to 1. A near miss ("colour", "color") counts less than the word itself. */
function alike(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (Math.min(a.length, b.length) < 3) return 0;
  const same = 1 - distance(a, b) / Math.max(a.length, b.length);
  return same >= 0.65 ? same * 0.8 : 0;
}

/** At most this many words on one side stand for one on the other: "vision-language" for "vision" "language". */
const MOST = 3;

/**
 * The moment each of our words is said, from the words the recognizer heard in the recording. Our words and theirs are lined
 * up so that as many as possible are the same, in order. A word of ours that has no partner ("1,200" when it heard "one
 * thousand two hundred", or one it didn't hear at all) gets the time between the words around it, shared by length. Every
 * word gets a time, they never go backwards, and the last one ends where the last sound does.
 */
export function alignWords(ours: string[], heard: Heard[], duration: number): { times: Timed[]; matched: number } {
  const a = ours.map(plainWord);
  const b = piecesOf(heard);
  const n = a.length, m = b.length;
  // score[i][j]: the most that the first i of ours and the first j of theirs can have in common. how: the step that got there.
  const score = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const how = Array.from({ length: n + 1 }, () => new Int8Array(m + 1)); // 0 skip ours, -1 skip theirs, k>0 theirs k to 1, k<-1 ours -k to 1
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    if (!i && !j) continue;
    let best = -1, way = 0;
    if (i) { best = score[i - 1][j]; way = 0; }
    if (j && score[i][j - 1] > best) { best = score[i][j - 1]; way = -1; }
    if (!i || !j) { score[i][j] = best; how[i][j] = way; continue; }
    // Words that were run together or split up only count when they're exactly the same, or "q records" would be "records".
    for (let k = 1; k <= MOST && k <= j; k++) {
      const joined = b.slice(j - k, j).map((x) => x.word).join("");
      const s = k === 1 ? alike(a[i - 1], joined) : a[i - 1] === joined ? 1 : 0;
      // A tie goes to the match, so a word is never left without a partner it had.
      if (s && score[i - 1][j - k] + s >= best) { best = score[i - 1][j - k] + s; way = k; }
    }
    for (let k = 2; k <= MOST && k <= i; k++) {
      if (!b[j - 1].word || a.slice(i - k, i).join("") !== b[j - 1].word) continue;
      if (score[i - k][j - 1] + 1 >= best) { best = score[i - k][j - 1] + 1; way = -k; }
    }
    score[i][j] = best;
    how[i][j] = way;
  }

  const times: (Timed | null)[] = Array(n).fill(null);
  let matched = 0;
  for (let i = n, j = m; i > 0 || j > 0;) {
    const way = how[i][j];
    if (i && way === 0) { i--; continue; }
    if (way === -1) { j--; continue; }
    if (way > 0) {
      times[i - 1] = { start: b[j - way].start, end: b[j - 1].end };
      matched++;
      i--; j -= way;
      continue;
    }
    // Several of ours were said as one of theirs: its time is shared by their length.
    const k = -way, { start, end } = b[j - 1];
    const lengths = a.slice(i - k, i).map((w) => w.length + 1);
    const total = lengths.reduce((x, y) => x + y, 0);
    let at = start;
    lengths.forEach((len, x) => {
      const to = at + ((end - start) * len) / total;
      times[i - k + x] = { start: at, end: to };
      at = to;
    });
    matched += k;
    i -= k; j--;
  }

  // Words without a partner share the time between the ones around them.
  const first = m ? b[0].start : 0;
  const last = m ? Math.max(b[m - 1].end, first) : duration;
  for (let i = 0; i < n;) {
    if (times[i]) { i++; continue; }
    let k = i;
    while (k < n && !times[k]) k++;
    const from = i ? times[i - 1]!.end : first;
    const to = Math.max(from, k < n ? times[k]!.start : last);
    const lengths = a.slice(i, k).map((w) => w.length + 1);
    const total = lengths.reduce((x, y) => x + y, 0);
    let at = from;
    for (let x = i; x < k; x++) {
      const end = at + ((to - from) * lengths[x - i]) / total;
      times[x] = { start: at, end };
      at = end;
    }
    i = k;
  }

  // Never backwards, and never into the next word.
  const out = times as Timed[];
  for (let i = 0; i < n; i++) {
    const before = i ? out[i - 1] : { start: 0, end: 0 };
    const start = Math.max(out[i].start, before.start);
    out[i] = { start, end: Math.max(start, out[i].end) };
    if (i && out[i - 1].end > start) out[i - 1] = { ...out[i - 1], end: start };
  }
  return { times: out, matched };
}

// How fast he talks, over 2,438 recordings in our voices (Dec 21): a word takes this long for each of its letters and two more,
// a comma five more, after a short silence at the start and before one at the end.
const GUESS = { LETTER_S: 0.05, WORD: 2, COMMA: 5, QUIET_S: 0.11 };
/**
 * About when each word of a sentence is said, for the seconds before its recording has been heard back. On those recordings a
 * word in the first 2 s begins 0.15 s from here on average. Later ones drift (0.4 s), and by then the real times are there.
 */
export function guessTimes(words: string[]): { times: Timed[]; duration: number } {
  let at = GUESS.QUIET_S;
  const times = words.map((word) => {
    const start = at;
    at += (word.replace(/[^\p{L}\p{N}]/gu, "").length + GUESS.WORD + (/[,;:—]$/.test(word) ? GUESS.COMMA : 0)) * GUESS.LETTER_S;
    return { start, end: at };
  });
  return { times, duration: at + GUESS.QUIET_S };
}

/** The word being said at this moment of a sentence's recording, counted from 0. -1 before the first one starts. */
export function wordAt(times: Timed[], t: number): number {
  let i = -1;
  while (i + 1 < times.length && times[i + 1].start <= t) i++;
  return i;
}

/**
 * What a microphone heard is his own voice from the speakers, and not the student: every word of it is in what he's saying, in
 * that order. Someone who talks over him says a word of their own sooner or later.
 */
export function isEcho(heard: string, saying: string): boolean {
  // "vision-language" may be heard as two words.
  const sounds = (text: string) => tokensOf(text).flatMap((t) => text.slice(t.from, t.to).split(/[^\p{L}\p{N}]+/u)).map(plainWord).filter(Boolean);
  const words = sounds(heard);
  const his = sounds(saying);
  if (!words.length) return false;
  let at = 0;
  for (const w of words) {
    while (at < his.length && alike(w, his[at]) === 0) at++;
    if (at === his.length) return false;
    at++;
  }
  return true;
}
