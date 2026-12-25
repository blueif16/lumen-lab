// The address in the help words (lib/roadmap/help.ts) can be pressed wherever they stand: on a course's page, under the search
// box, in his bubble, in the chat and on a board.
import type { ReactNode } from "react";
import { HELP_AT } from "@/components/course/words";
import type { Help } from "@/lib/danger";

/** The same text, with a link where the address stands in it. */
export function withHelp(text: string): ReactNode {
  if (!text.includes(HELP_AT)) return text;
  const [before, ...rest] = text.split(HELP_AT);
  return <>{before}{rest.map((after, i) => <span key={i}><a href={`https://${HELP_AT}`} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4">{HELP_AT}</a>{after}</span>)}</>;
}

/** The library's box may stand at the lower edge of the window. They don't have to look for the words under it. */
const inView = (e: HTMLElement | null) => e?.scrollIntoView({ block: "nearest" });

/** The help words where nothing is searched or planned: what stands there instead of "nothing on this yet" and its button. */
export const HelpWords = ({ help }: { help: Help }) => (
  <div ref={inView} role="status" lang={help.language} className="scroll-mb-8">
    <p className="font-display text-[27px] leading-tight">{help.title}</p>
    <p className="mt-2 max-w-[36rem] text-[15px] leading-relaxed text-navy/80">{withHelp(help.words)}</p>
  </div>
);
