// Bytes → text, on the server and in the import box. Nearly everything is UTF-8 today, but a text file from an older computer
// is in the letters of its own country, and nothing in it says which: read by the wrong ones, a Japanese text comes out as
// Chinese nonsense that looks like a text to everybody but its reader. So the text is read by each of them, and the one it
// makes ordinary words in is it.

/**
 * The letters people write most in a language, and how much of what isn't ASCII they make up in an ordinary text. Languages
 * in Latin letters have all of their own ones here, because these are few: what isn't among them is another language's.
 */
const OFTEN: { encodings: string[]; letters: string; share: number; latin?: true }[] = [
  ...["àâçéèêëîïôùûüÿœæ", "äöüßé", "áéíóúüñ", "àèéìíòóùú", "áâãàçéêíóôõú", "æøåéöä", "éëïóöüèá"].map((letters) => ({ encodings: ["windows-1252"], letters, share: 1, latin: true as const })),
  ...["ąćęłńóśźż", "áčďéěíňóřšťúůýž", "áéíóöőúüű", "áäčďéíĺľňóôŕšťúýž", "čćđšž", "ăâîşţ"].map((letters) => ({ encodings: ["windows-1250"], letters, share: 1, latin: true as const })),
  { encodings: ["windows-1254"], letters: "çğıöşüâîûİ", share: 1, latin: true },
  { encodings: ["windows-1251", "koi8-r"], letters: "оеаинтсрвлкмдпуяыі", share: 0.8 },
  { encodings: ["windows-1253"], letters: "αοιετσνηυρκπςάόίέή", share: 0.8 },
  { encodings: ["windows-1255"], letters: "יוהלאמרתבשנ", share: 0.7 },
  { encodings: ["windows-1256"], letters: "اليومنرتبهةعسفد", share: 0.75 },
  { encodings: ["windows-874"], letters: "านรอกเงมยลวดทสตะ่้ัิี", share: 0.75 },
  { encodings: ["gb18030"], share: 0.3, letters: "的一是不了在有人这上大来和我个中地为子他生到说们国年着就那要下以会自之可也后能而于用时行方成所分前对开发作面同经法学点进水体种现理动本高长与天小从等度变化或其间电两此数" },
  { encodings: ["big5"], share: 0.3, letters: "的一是不了在有人這上大來和我個中地為子他生到說們國年著就那要下以會自之可也後能而於用時行方成所分前對開發作面同經法學點進水體種現理動本高長與天小從等度變化或其間電兩此數" },
  { encodings: ["shift_jis", "euc-jp"], letters: "あいうえおかがきぎくけげこごさしじすずせそただちっつてでとどなにねのはばびへべほまみむめもゃやゆょよらりるれろわをん", share: 0.4 },
  { encodings: ["euc-kr"], letters: "이다는을의에가고하지로도은를한기사리인서어자나대스시그해있과으아수정부일전보라것게적들만제상", share: 0.5 },
];
/** Signs that stand in a text of any language, such as “ ” ° and 。 tell nothing. One like ¿ or ¹ in the middle of a word was a letter. */
const SIGNS = /(?<!\p{L})[\u00a0-\u00bf]|[\u00a0-\u00bf](?!\p{L})|[\u2010-\u2122\u3000-\u3020\uff00-\uff0f\uff1a-\uff20\uff5e]/gu;
/** This many bytes, from the first that isn't ASCII, say what a file is in. */
const SAMPLE = 60_000;

const count = (text: string, what: RegExp) => text.match(what)?.length ?? 0;
/** How much of `text`, which isn't ASCII, is what people write in that language: up to 1. */
function ordinary(text: string, { letters, share, latin }: (typeof OFTEN)[number]): number {
  const all = count(text, /[^\p{ASCII}]/gu) - count(text, SIGNS);
  // A letter of another alphabet beside a Latin one was read wrong.
  const theirs = count(text, latin ? new RegExp(`[${letters}]`, "giu") : new RegExp(`(?<![a-z])[${letters}](?![a-z])`, "gu"));
  return all > 0 ? Math.min(1, theirs / all / share) : 0;
}

/** `said`: the encoding that a server or the page itself names. It counts, unless the text is plainly UTF-8. */
export function decodeText(data: Uint8Array, said?: string): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data);
  const from = data.findIndex((b) => b > 0x7f);
  const sample = data.subarray(from, from + SAMPLE);
  const utf8 = from < 0 ? "" : new TextDecoder().decode(sample, { stream: true });
  // Other letters are hardly ever right as UTF-8. A file with one broken place is UTF-8 all the same.
  if (from >= 0 && count(utf8, /[^\p{ASCII}\ufffd]/gu) > count(utf8, /\ufffd/g)) return new TextDecoder().decode(data);
  // UTF-16 would have begun with its mark: a page that only says so is UTF-8, as in a browser.
  if (said && !/^utf-?(8|16)/i.test(said)) try { return new TextDecoder(said).decode(data); } catch { /* a name nobody knows */ }
  if (from < 0) return new TextDecoder().decode(data);

  let best = { encoding: "windows-1252", score: 0 };
  for (const language of OFTEN) for (const encoding of language.encodings) {
    let read: string;
    try { read = new TextDecoder(encoding, { fatal: true }).decode(sample, { stream: true }); } catch { continue; }
    const score = ordinary(read, language);
    if (score > best.score) best = { encoding, score };
  }
  return new TextDecoder(best.encoding).decode(data);
}

/** A web page's bytes, by the encoding its server named (`said`) or the page's own. */
export const decodeHtml = (data: Uint8Array, said?: string): string =>
  decodeText(data, said ?? /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(new TextDecoder("latin1").decode(data.subarray(0, 4096)))?.[1]);
