// Pieces both course pages share.
import type { ComponentProps } from "react";
import type { ApiError } from "@/lib/types";

const LOOKS = {
  main: "bg-slide text-ink hover:bg-slide/75 disabled:bg-line disabled:text-ink-dim",
  line: "border border-line bg-card text-ink hover:border-ink-dim disabled:text-ink-dim",
} as const;

export function BoardButton({ look = "main", className = "", ...props }: ComponentProps<"button"> & { look?: keyof typeof LOOKS }) {
  return <button type="button" {...props} className={`h-11 shrink-0 cursor-pointer rounded-md px-5 text-[15px] font-semibold disabled:cursor-default ${LOOKS[look]} ${className}`} />;
}

/** The answer as JSON. Throws when the request failed. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body as ApiError | null)?.error ?? `${res.status}`);
  return body as T;
}
