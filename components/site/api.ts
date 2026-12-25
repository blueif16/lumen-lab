// The outside pages' calls to the course-map pipeline and the accounts (lib/roadmap/types.ts, lib/account/types.ts).
import type { Me } from "@/lib/account/types";
import type { CourseMap, SearchResult } from "@/lib/roadmap/types";
import type { ApiError } from "@/lib/types";

const json = async <T>(res: Response) => (await res.json().catch(() => null)) as T;

/** A route said no: its own words for why, which also say when it can be done if that is all that's in the way. null: it had none. */
export type Refused = { ok: false; error: string | null };

async function send<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | Refused> {
  const res = await fetch(url, init);
  const body = await json<T & Partial<ApiError>>(res);
  if (res.ok) return { ok: true, body: body as T };
  return { ok: false, error: body?.error ?? null };
}
const post = (body?: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

export async function searchFor(q: string): Promise<SearchResult> {
  const r = await send<SearchResult>(`/api/search?q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error(r.error ?? "The search failed");
  return r.body;
}

export const planMap = (topic: string) => send<{ courseId: string }>("/api/maps", post({ topic }));
export const makeUnit = (courseId: string, n: number) => send<null>(`/api/courses/${courseId}/units/${n}`, post());

/** The course's map, or null when it has none (imported slides). */
export async function getMap(courseId: string): Promise<CourseMap | null> {
  const res = await fetch(`/api/courses/${courseId}/map`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(String(res.status));
  return json<CourseMap>(res);
}

export const joinMailingList = (email: string) => send<null>("/api/mailing-list", post({ email }));
export const getMe = () => send<Me>("/api/me", { cache: "no-store" });
export const signUp = (name: string, email: string, password: string) => send<Me>("/api/account/signup", post({ name, email, password }));
export const signIn = (email: string, password: string) => send<Me>("/api/account/signin", post({ email, password }));
export const signOut = () => send<null>("/api/account/signout", post());
export const updateMe = (change: { name?: string; avatar?: Me["avatar"] }) =>
  send<Me>("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(change) });
