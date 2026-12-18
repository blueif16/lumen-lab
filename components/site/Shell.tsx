// The frame of every page around the slides: the bar at the top and the foot of the page. The learning session has its own.
import Link from "next/link";
import type { ReactNode } from "react";
import { Mascot } from "@/components/guide/Mascot";
import { copy } from "@/lib/copy";
import "./site.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type Place = "home" | "explore" | "library" | null;

function Logo() {
  return (
    <Link href="/" aria-label={copy.site.nav.home} className="flex items-center gap-2 rounded-md text-[21px] font-semibold tracking-tight">
      <span className="-mt-1"><Mascot face="pleased" size={30} /></span>
      {copy.app.name}
    </Link>
  );
}

export function Shell({ at, children, ground = "paper" }: { at: Place; children: ReactNode; ground?: "paper" | "plain" }) {
  const link = (href: string, here: boolean, label: string) => (
    <Link href={href} aria-current={here ? "page" : undefined}
      className={cx("relative grid h-10 place-items-center rounded-md px-3 text-[15px] font-medium hover:bg-ink/6", here ? "text-ink" : "text-ink-dim hover:text-ink")}>
      {label}
      {here && <span aria-hidden className="absolute inset-x-3 -bottom-0.5 h-1 rounded-full bg-you" />}
    </Link>
  );
  return (
    <div className={cx("flex min-h-full flex-col", ground === "paper" ? "paper" : "bg-ground")}>
      <header className="sticky top-0 z-40 border-b border-ink/10 bg-ground/90 backdrop-blur-sm">
        <nav className="mx-auto flex h-16 max-w-[76rem] items-center gap-2 px-5 sm:px-8">
          <Logo />
          <div className="ml-auto flex items-center gap-1">
            {link("/explore", at === "explore", copy.site.nav.explore)}
            {link("/courses", at === "library", copy.site.nav.library)}
            <Link href="/courses#import" className="ml-2 hidden h-10 items-center rounded-md bg-slide px-4 text-[15px] font-semibold text-ink hover:bg-slide/75 sm:flex">
              {copy.site.nav.import}
            </Link>
          </div>
        </nav>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="border-t-2 border-ink bg-card">
        <div className="mx-auto grid max-w-[76rem] gap-6 px-5 py-10 sm:grid-cols-[1fr_auto] sm:items-end sm:px-8">
          <div>
            <Logo />
            <p className="mt-3 max-w-md text-[15px] text-ink-dim">{copy.site.footer}</p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-[15px] font-medium">
            <Link href="/explore" className="hover:underline">{copy.site.nav.explore}</Link>
            <Link href="/courses" className="hover:underline">{copy.site.nav.library}</Link>
            <Link href="/courses#import" className="hover:underline">{copy.site.nav.import}</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
