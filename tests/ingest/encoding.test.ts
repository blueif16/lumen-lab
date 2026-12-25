// A text file from an older computer: which country's letters it is in shows only in its words. Each text here is turned into
// the bytes such a file has, by asking the platform's decoder which bytes make which letter.
import { describe, expect, it } from "vitest";
import { pick } from "../../components/course/picked";
import { decodeHtml, decodeText } from "../../lib/ingest/encoding";
import { readMaterial } from "../../lib/ingest/material-file";

const tables = new Map<string, Map<string, number[]>>();
function tableOf(encoding: string) {
  const known = tables.get(encoding);
  if (known) return known;
  const table = new Map<string, number[]>(), decoder = new TextDecoder(encoding);
  const add = (...bytes: number[]) => { const c = decoder.decode(new Uint8Array(bytes)); if ([...c].length === 1 && c !== "\ufffd" && !table.has(c)) table.set(c, bytes); };
  for (let a = 0; a < 256; a++) add(a);
  if (/^(gb|big|shift|euc)/.test(encoding)) for (let a = 0x81; a < 0xff; a++) for (let b = 0x40; b < 0xff; b++) add(a, b);
  tables.set(encoding, table);
  return table;
}
const written = (text: string, encoding: string) => new Uint8Array([...text].flatMap((c) => tableOf(encoding).get(c) ?? (() => { throw new Error(`${encoding} has no ${c}`); })()));

const TEXTS: [string, string][] = [
  ["shift_jis", "光合成とは、植物が光エネルギーを使って二酸化炭素と水から有機物を合成し、酸素を放出する反応である。"],
  ["euc-jp", "月は近い側の海水を地球よりも強く引っぱるので、そこでは海が盛り上がり、一日に二回満潮になる。"],
  ["gb18030", "光合作用是绿色植物利用光能，将二氧化碳和水转化为有机物并释放氧气的过程。叶绿体是进行光合作用的场所。"],
  ["big5", "光合作用是綠色植物利用光能，將二氧化碳和水轉化為有機物並釋放氧氣的過程。葉綠體是進行光合作用的場所。"],
  ["euc-kr", "광합성은 식물이 빛 에너지를 이용하여 이산화탄소와 물로 유기물을 만들고 산소를 내보내는 과정이다."],
  ["windows-1251", "Луна притягивает воду на ближней стороне сильнее, чем Землю под ней, и поэтому там прилив."],
  ["windows-1251", "Місяць притягує воду на ближньому боці сильніше, ніж Землю під нею, і тому там приплив."],
  ["koi8-r", "Фотосинтез - это процесс образования органических веществ из углекислого газа и воды на свету."],
  ["windows-1253", "Η Σελήνη έλκει το νερό στην κοντινή πλευρά πιο δυνατά από τη Γη κάτω από αυτό."],
  ["windows-1255", "הירח מושך את המים בצד הקרוב חזק יותר מאשר את כדור הארץ שמתחתיו, ולכן יש שם גאות."],
  ["windows-1256", "يجذب القمر الماء في الجانب القريب بقوة أكبر من الأرض تحته، ولذلك يحدث المد هناك."],
  ["windows-874", "ดวงจันทร์ดึงน้ำด้านใกล้แรงกว่าโลกที่อยู่ข้างใต้ จึงเกิดน้ำขึ้นที่นั่น"],
  ["windows-1250", "Księżyc przyciąga wodę po bliższej stronie silniej niż Ziemię pod nią, dlatego jest tam przypływ."],
  ["windows-1250", "Měsíc přitahuje vodu na bližší straně silněji než Zemi pod ní, a proto je tam příliv."],
  ["windows-1254", "Ay yakın taraftaki suyu altındaki Dünya'dan daha güçlü çeker, bu yüzden orada deniz yükselir."],
  ["windows-1252", "La Lune attire l'eau du côté proche plus fort que la Terre, et c'est là que la mer monte à marée haute."],
  ["windows-1252", "Der Mond zieht das Wasser auf der nahen Seite stärker an, und deshalb ist dort Flut."],
  ["windows-1252", "The café charges £3 for “tides”."],
];

describe("a text file that isn't UTF-8", () => {
  it("is read in the letters it was written in", () => {
    for (const [encoding, text] of TEXTS) expect(decodeText(written(text, encoding)), encoding).toBe(text);
  });

  it("becomes a course's text, and a saved page that doesn't name its letters does too", async () => {
    const [encoding, text] = TEXTS[0];
    expect((await readMaterial(written(text.repeat(4), encoding), "光合成.txt")).doc.blocks.map((b) => b.text).join("")).toBe(text.repeat(4));
    expect(decodeHtml(written(`<p>${text}</p>`, encoding))).toBe(`<p>${text}</p>`);
  });

  it("is something to read for the import box too, and no slide, when it is a short article saved from the web", async () => {
    const [encoding, text] = TEXTS[1];
    const page = `<!doctype html><meta charset="${encoding}"><article>${`<p>${text.repeat(3)}</p>`.repeat(11)}</article>`;
    expect((await pick([new File([written(page, encoding)], "潮汐.html")])).document?.name).toBe("潮汐.html");
  });
});

describe("a text file in UTF-8", () => {
  it("stays UTF-8 with a broken place in it, and whatever the page says", () => {
    const text = Buffer.from("Größe und Maß für Ebbe, Flut und Gezeiten");
    expect(decodeText(Buffer.concat([text, Buffer.from([0xe2, 0x80])]))).toBe(`${text}\ufffd`);
    expect(decodeText(text, "iso-8859-1")).toBe(String(text));
    expect(decodeHtml(Buffer.from('<meta charset="utf-16"><p>Tides</p>'))).toContain("<p>Tides</p>");
  });
});
