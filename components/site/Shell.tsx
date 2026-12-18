// The frame of the outside pages. There is no bar across the top: the wordmark sits in the top left corner of the page's
// own composition, the way around and the person in the top right (docs/design/explore.md). The learning session has its own.
import Link from "next/link";
import type { ReactNode } from "react";
import { copy } from "@/lib/copy";
import { Avatar } from "./Avatar";
import { Wordmark } from "./Marks";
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

/** night: the outside look. day: the landing page's light ground, until it's redone (the user: "we will fix a lot about it later"). */
export function Shell({ at, children, className, tone = "night" }: { at: Place; children: ReactNode; className?: string; tone?: "night" | "day" }) {
  return (
    <div className={cx("outside relative flex min-h-full flex-col", tone === "day" && "day", className)}>
      <Corners at={at} />
      <div className="flex-1">{children}</div>
      <footer className="bg-night">
        <div className="mx-auto grid max-w-[90rem] gap-8 px-5 pt-16 pb-12 sm:grid-cols-[1fr_auto] sm:items-end sm:px-10">
          <div>
            <Wordmark size={22} />
            <p className="mt-4 max-w-md font-display text-[17px] leading-relaxed text-bone-dim">{copy.site.footer}</p>
          </div>
          <div className="flex flex-wrap gap-x-7 gap-y-2 text-[15px]">
            <Link href="/" className="corner-link">{copy.site.nav.search}</Link>
            <Link href="/explore" className="corner-link">{copy.site.nav.explore}</Link>
            <Link href="/courses" className="corner-link">{copy.site.nav.library}</Link>
            <Link href="/about" className="corner-link">{copy.site.nav.about}</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
