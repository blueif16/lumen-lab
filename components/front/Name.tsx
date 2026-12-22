"use client";
// The name on a page under the front page: him as the logo beside it, as on the front page, and a way back there.
import Link from "next/link";
import { Mascot } from "@/components/guide/Mascot";
import { BACK } from "@/components/site/PageSlide";
import { copy } from "@/lib/copy";
import "./front.css";
import "./courses.css";

export function Name() {
  return (
    <Link href="/" transitionTypes={BACK} aria-label={copy.site.nav.home} className="c-name">
      <Mascot face="pleased" side="right" size={52} />
      <span className="f-name">{copy.front.title}</span>
    </Link>
  );
}
