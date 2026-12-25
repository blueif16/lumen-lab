"use client";
// A day by their own clock. The server's can be a day apart from it, so it's only written once the page is in their browser.
import { useSyncExternalStore } from "react";

const never = () => () => {};
export const useIsHere = () => useSyncExternalStore(never, () => true, () => false);

const NOT_YET = "\u00a0";
export function Day({ at }: { at: number }) {
  return <span>{useIsHere() ? new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : NOT_YET}</span>;
}
