"use client";
// On a page with cards of courses: while a card waits for something (a plan, a unit, slides being read, the day a unit opens), the
// page asks now and then what the card would say, and is made again on the server when that has changed. So the cards have one
// source, and a page whose courses are all at rest asks nothing (docs/design/courses.md).
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { keepUp, type waitingIn } from "./keep-up";
import { api } from "./ui";

/** Takes what waitingIn gives. `lines`: what the cards that wait say on the page now. */
export function KeepUp({ lines, busy, at }: ReturnType<typeof waitingIn>) {
  const router = useRouter();
  // As text, which stays the same as long as they say the same.
  const said = JSON.stringify(lines);
  useEffect(() => {
    const shown = Object.entries(JSON.parse(said) as Record<string, string>);
    if (!shown.length) return;
    const url = `/api/courses/news?of=${shown.map(([id]) => id).join(",")}`;
    return keepUp(async () => {
      const now = await api<Record<string, string>>(url, { cache: "no-store" });
      if (shown.some(([id, line]) => now[id] !== line)) router.refresh();
    }, { busy, at });
  }, [router, said, busy, at]);
  return null;
}
