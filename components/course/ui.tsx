// Pieces both course pages share.
import type { ComponentProps, CSSProperties, MouseEvent } from "react";
import { sendCourseFiles } from "@/lib/client/uploads";
import type { ApiError } from "@/lib/types";
import { words } from "./words";

const LOOKS = {
  main: "bg-slide text-ink hover:bg-slide/75 disabled:bg-line disabled:text-ink-dim",
  line: "border border-line bg-card text-ink hover:border-ink-dim disabled:text-ink-dim",
} as const;

export function BoardButton({ look = "main", className = "", ...props }: ComponentProps<"button"> & { look?: keyof typeof LOOKS }) {
  return <button type="button" {...props} className={`h-11 shrink-0 cursor-pointer rounded-md px-5 text-[15px] font-semibold disabled:cursor-default ${LOOKS[look]} ${className}`} />;
}

/** From this many letters on a word may be divided at its syllables. */
const LONG = 18;
/** Letters as wide as two of the others. */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
/**
 * For a heading with the class c-fit (components/front/courses.css), whose type gets smaller until its longest word fits on a
 * line and the whole of it on a few lines. Chinese, Japanese and Thai have no spaces between words and break anywhere.
 */
export function fitted(text: string): { style: CSSProperties; "data-long"?: true } {
  const longest = Math.max(1, ...text.split(/[\s\p{Dash}/\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]+/u).map((w) => [...w].length));
  const letters = Math.max(1, [...text].length + (text.match(WIDE)?.length ?? 0));
  return { style: { "--longest": longest, "--letters": letters } as CSSProperties, ...(longest >= LONG && { "data-long": true as const }) };
}

/** The server answered, and it was a no. `said`: its own words for why, when it gave any. */
export class Refused extends Error {
  constructor(readonly status: number, readonly said: string | null) { super(said ?? String(status)); }
}

/** The answer as JSON. Throws Refused, or fetch's own error when nothing came back. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Refused(res.status, (body as ApiError | null)?.error ?? null);
  return body as T;
}

/** Puts files with slides into a course of theirs. Gives the names of those that couldn't be read; throws like `api` when none was looked at. */
export async function putSlides(courseId: string, files: File[]): Promise<string[]> {
  const res = await sendCourseFiles(courseId, files);
  const body = (await res.json().catch(() => null)) as ({ skipped?: string[] } & Partial<ApiError>) | null;
  if (!res.ok && !body?.skipped) throw new Refused(res.status, body?.error ?? null);
  return body?.skipped ?? [];
}

/**
 * What stands at a button that failed: the server's own words when it gave a reason (the day's limit), words about the internet
 * when nothing came back at all (fetch throws a TypeError then), else the button's `ordinary` ones.
 */
export const whyNot = (e: unknown, ordinary: string): string =>
  e instanceof Refused ? e.said ?? ordinary : e instanceof TypeError ? words.notSent : ordinary;

/** For a link: without the internet the browser would leave the page for its own error page, so it stays and `say` gets the words, and null once the internet is back. */
export function unlessOffline(e: MouseEvent, say: (why: string | null) => void) {
  if (navigator.onLine) return;
  e.preventDefault();
  say(words.notSent);
  window.addEventListener("online", () => say(null), { once: true });
}
