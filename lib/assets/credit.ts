// Who made the models, pictures and sounds of a lab, for the student to see under it (docs/design/lab3d-assets.md). Creative
// Commons licences ask for the work's name, its maker, the source, the licence and that it was changed; everybody else whose
// work we use is named the same way. Only what we built ourselves needs no line.
import type { AssetCredit, AssetInfo, AssetKind } from "./types";

/** The licence of what we built ourselves, in the register (./shared.ts). */
export const OUR_OWN = "made by LearnEase for LearnEase";

/** One line under a lab. */
export interface CreditLine {
  kind: AssetKind;
  /** The work and who made it. It links to `url`. */
  text: string;
  url: string;
  /** What goes between: a comma, or nothing where the maker has words of their own for the licence. */
  join: ", " | " ";
  licence: string;
  /** Where the licence can be read. */
  licenceUrl: string | null;
  changed: boolean;
}

/** The page of a Creative Commons licence: "CC BY-SA 4.0", "CC0 1.0". null: another kind of licence. */
export function licenceUrl(licence: string): string | null {
  if (/^CC0\b/.test(licence)) return "https://creativecommons.org/publicdomain/zero/1.0/";
  const [, terms, version] = /^CC (BY(?:-(?:SA|NC|ND))*) (\d\.\d)/.exec(licence) ?? [];
  return terms ? `https://creativecommons.org/licenses/${terms.toLowerCase()}/${version}/` : null;
}

const lineOf = (kind: AssetKind, c: AssetCredit): CreditLine => ({
  kind, text: `${c.title}, ${c.author}`, url: c.url,
  join: c.licenceWords ? " " : ", ", licence: c.licenceWords ?? c.licence, licenceUrl: licenceUrl(c.licence), changed: !!c.changes,
});

/** The lines of a lab's assets, one for each work: two models made from the same one share it. */
export function creditsOf(assets: readonly Pick<AssetInfo, "kind" | "credit">[]): CreditLine[] {
  const lines = assets.flatMap((a) => (a.credit && a.credit.licence !== OUR_OWN ? [lineOf(a.kind, a.credit)] : []));
  return lines.filter((l, i) => lines.findIndex((x) => x.text === l.text && x.url === l.url) === i);
}
