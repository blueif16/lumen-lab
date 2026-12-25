// The ways to the pages about the person themselves, in one quiet line: in the account's card, and at the foot of /courses.
import Link from "next/link";
import { FORWARD } from "@/components/site/PageSlide";
import type { THEIRS } from "@/components/site/theirs";
import "./courses.css";

export const Ways = ({ to }: { to: typeof THEIRS }) => (
  <p className="c-ways">{to.map(({ href, label }) => <Link key={href} href={href} transitionTypes={FORWARD} className="c-quiet">{label}</Link>)}</p>
);
