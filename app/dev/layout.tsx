import { notFound } from "next/navigation";
import type { ReactNode } from "react";

/**
 * The /dev pages are ours, for looking at parts of the app on a dev server. A deployed app answers 404 for all of them: a
 * page anyone could open must not spend credits or show test data. The build doesn't render them either.
 */
export default function DevLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound();
  return children;
}
