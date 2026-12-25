// The top of a course page, which isn't a bar: the way back on the left, the name in the middle, who they are on the right.
import Link from "next/link";
import { BACK } from "@/components/site/PageSlide";
import type { ReactNode } from "react";
import type { Me } from "@/lib/account/types";
import { Account } from "./Account";
import { Arrow } from "./Arrow";
import { Name } from "./Name";

/** `end`: what stands on the right instead of the person. */
export function Top({ back, me = null, end }: { back: { href: string; word: string; label: string }; me?: Me | null; end?: ReactNode }) {
  return (
    <header className="c-top">
      <Link href={back.href} transitionTypes={BACK} aria-label={back.label} className="c-pill c-return">
        <span className="c-dot"><Arrow back /></span>
        <span className="c-pill-word">{back.word}</span>
      </Link>
      <Name />
      {end ?? <Account me={me} />}
    </header>
  );
}
