"use client";
// On a page with cards of courses: while a card waits for something (a plan, a unit, slides being read, the day a unit opens), the
// page asks now and then what the card would say, and is made again on the server when that has changed. So the cards have one
// source, and a page whose courses are all at rest asks nothing (docs/design/courses.md). It's also made again when they come back to it.
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { keepUp, type waitingIn } from "./keep-up";
import { api } from "./ui";

/** The pages they have left, by Next's own name for each, which is the same again when the browser's Back shows one as it was. */
const left = new Set<string>();

/** Takes what waitingIn gives. `lines`: what the cards that wait say on the page now. */
export function KeepUp({ lines, busy, at }: ReturnType<typeof waitingIn>) {
  const router = useRouter(), page = router.bfcacheId;
  // In the meantime a course may have come, gone, or got another name or line.
  useEffect(() => {
    if (left.delete(page) && navigator.onLine) router.refresh();
    return () => { left.add(page); };
  }, [router, page]);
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
