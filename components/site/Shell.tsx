// The frame of the outside pages. There is no bar across the top: the wordmark sits in the top left corner of the page's
// own composition, the way around and the person in the top right (docs/design/explore.md). The learning session has its own.
import Link from "next/link";
import type { ReactNode } from "react";
import { copy } from "@/lib/copy";
import { Avatar } from "./Avatar";
import { THEIRS } from "./theirs";
import { Wordmark } from "./Wordmark";
import "./site.css";
import "./outside.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type Place = "home" | "explore" | "library" | "about" | null;

export function Corners({ at }: { at: Place }) {
  const link = (href: string, place: Place, label: string) => (
    <Link href={href} aria-current={at === place ? "page" : undefined} className="corner-link">{label}</Link>
  );
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
      <nav aria-label={copy.site.nav.label} className="mx-auto flex max-w-[90rem] items-center gap-6 px-5 pt-5 sm:px-10 sm:pt-7">
        <Link href="/" aria-label={copy.site.nav.home} className="pointer-events-auto rounded-md"><Wordmark /></Link>
        <div className="pointer-events-auto ml-auto flex items-center gap-5 text-[15px] sm:gap-7">
          <span className="hidden items-center gap-7 sm:flex">
            {link("/explore", "explore", copy.site.nav.explore)}
            {link("/courses", "library", copy.site.nav.library)}
            {link("/about", "about", copy.site.nav.about)}
          </span>
          <Avatar />
        </div>
      </nav>
    </div>
  );
}

/**
 * Every outside page, in Construction's colourway (app/globals.css; light everywhere, the user's decision of Dec 17).
 * `corners={false}`: nothing in the corners, for the front page, which has no way around at its top (docs/design/front.md).
 * `footer={false}`: no footer, for the front page, which ends with its own last section (no star, no links; user, Dec 20).
 */
export function Shell({ at, children, className, corners = true, footer = true }: { at: Place; children: ReactNode; className?: string; corners?: boolean; footer?: boolean }) {
  return (
    <div className={cx("outside relative flex min-h-full flex-col", className)}>
      {corners && <Corners at={at} />}
      <div className="flex-1">{children}</div>
      {footer && <footer className="bg-paper-deep">
        <div className="mx-auto grid max-w-[90rem] gap-8 px-5 pt-16 pb-12 sm:grid-cols-[1fr_auto] sm:items-end sm:px-10">
          <div>
            <Wordmark size={26} />
            <p className="mt-4 max-w-md font-display text-[17px] leading-relaxed text-navy-soft">{copy.site.footer}</p>
          </div>
          <div className="flex flex-wrap gap-x-7 gap-y-2 text-[15px]">
            <Link href="/search" className="corner-link">{copy.site.nav.search}</Link>
            <Link href="/explore" className="corner-link">{copy.site.nav.explore}</Link>
            <Link href="/courses" className="corner-link">{copy.site.nav.library}</Link>
            <Link href="/about" className="corner-link">{copy.site.nav.about}</Link>
            {THEIRS.map(({ href, label }) => <Link key={href} href={href} className="corner-link">{label}</Link>)}
          </div>
        </div>
      </footer>}
    </div>
  );
}
