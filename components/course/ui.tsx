// Pieces both course pages share.
import type { ComponentProps } from "react";
import type { ApiError } from "@/lib/types";

const LOOKS = {
  chalk: "bg-chalk text-board hover:bg-marker disabled:bg-board-line disabled:text-chalk-dim",
  line: "border border-board-line text-chalk hover:border-chalk-dim hover:bg-board-2 disabled:text-chalk-dim",
} as const;

export function BoardButton({ look = "chalk", className = "", ...props }: ComponentProps<"button"> & { look?: keyof typeof LOOKS }) {
  return <button type="button" {...props} className={`h-11 shrink-0 cursor-pointer rounded-md px-5 text-[15px] font-semibold disabled:cursor-default ${LOOKS[look]} ${className}`} />;
}

/** The answer as JSON. Throws when the request failed. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body as ApiError | null)?.error ?? `${res.status}`);
  return body as T;
}
