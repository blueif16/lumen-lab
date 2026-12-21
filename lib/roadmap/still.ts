// A picture of a slide as the student sees it, for the course pages and the search. Made on the first request in the
// same frame the import measures slides in, then kept under the data folder: a slide never changes once it's read.
import { eq } from "drizzle-orm";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { DATA_DIR, db, first, slides } from "../db";
import { FAKE_ORIGIN, openStage, within } from "../ingest/browser";
import { warmBrowser } from "../picture";
import { buildSrcdoc } from "../slide-kit/srcdoc";
import { DEFAULT_TOKENS } from "../types";

/** Wide enough for a card on a large screen, small enough to send a page of them. */
const WIDTH = 960;
const AT_ONCE = 2;
const ID = /^sl_[0-9a-z]{6,40}$/;
const fileOf = (id: string) => path.join(DATA_DIR, "stills", `${id}.webp`);

interface State { making: Map<string, Promise<Buffer | "failed">>; out: number; line: (() => void)[] }
const g = globalThis as unknown as { __learneaseStills?: State };
const state: State = (g.__learneaseStills ??= { making: new Map(), out: 0, line: [] });

async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (state.out >= AT_ONCE) await new Promise<void>((go) => state.line.push(go));
  else state.out++;
  try {
    return await work();
  } finally {
    const next = state.line.shift();
    if (next) next(); else state.out--;
  }
}

async function render(html: string, web: boolean): Promise<Buffer> {
  const doc = buildSrcdoc({ html, title: "", tokens: DEFAULT_TOKENS }, { token: "still", origin: FAKE_ORIGIN, source: "upload", interactive: false });
  const stage = await openStage(await warmBrowser(), doc, { web });
  try {
    await within(stage.frame.evaluate(() => document.fonts.ready.then(() => true)), 6_000, "Loading the fonts").catch(() => {});
    await stage.settle();
    const shot = await stage.page.screenshot({ timeout: 10_000 });
    return await sharp(shot).resize({ width: WIDTH }).webp({ quality: 80 }).toBuffer();
  } finally {
    await stage.close();
  }
}

/** The picture; null when there is no such slide or it hasn't been read yet; "failed" when it couldn't be made this time. */
export async function slideStill(id: string): Promise<Buffer | null | "failed"> {
  if (!ID.test(id)) return null;
  const file = fileOf(id);
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const row = await first(db.select({ html: slides.html, sourceKind: slides.sourceKind }).from(slides).where(eq(slides.id, id)).limit(1));
  if (!row?.html) return null;
  let making = state.making.get(id);
  if (!making) {
    making = turn(() => render(row.html, row.sourceKind === "html")).then((webp) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, webp);
      fs.renameSync(tmp, file);
      return webp;
    }).catch((e) => {
      console.error(`[stills] ${id}:`, (e as Error).message);
      return "failed" as const;
    }).finally(() => state.making.delete(id));
    state.making.set(id, making);
  }
  return making;
}
