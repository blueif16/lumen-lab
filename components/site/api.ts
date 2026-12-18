// The outside pages' calls to the course-map pipeline and the accounts (lib/roadmap/types.ts, lib/account/types.ts).
// Until those routes are merged, a missing route (Next's own 404 page, not JSON) falls back to ./standin.ts.
import type { Me } from "@/lib/account/types";
import type { CourseMap, NotToday, SearchResult } from "@/lib/roadmap/types";
import * as standin from "./standin";

/** The route isn't there yet: Next answers with its HTML 404 page. A route's own 404 is JSON. */
const missing = (res: Response) => (res.status === 404 || res.status === 405) && !(res.headers.get("content-type") ?? "").includes("json");
const json = async <T>(res: Response) => (await res.json().catch(() => null)) as T;

export type Refused = { ok: false; error: string; opensAt: number | null };

async function send<T>(url: string, init: RequestInit | undefined, fallback: () => T | Promise<T>): Promise<{ ok: true; body: T } | Refused> {
  const res = await fetch(url, init);
  if (missing(res)) return { ok: true, body: await fallback() };
  const body = await json<T & Partial<NotToday>>(res);
  if (res.ok) return { ok: true, body: body as T };
  return { ok: false, error: body?.error ?? String(res.status), opensAt: typeof body?.opensAt === "number" ? body.opensAt : null };
}
const post = (body?: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

export async function searchFor(q: string): Promise<SearchResult> {
  const r = await send<SearchResult>(`/api/search?q=${encodeURIComponent(q)}`, undefined, () => standin.search(q));
  if (!r.ok) throw new Error(r.error);
  return r.body;
}

export const planMap = (topic: string) => send<{ courseId: string }>("/api/maps", post({ topic }), () => standin.planMap(topic));
export const makeUnit = (courseId: string, n: number) => send<null>(`/api/courses/${courseId}/units/${n}`, post(), () => null);

/** The course's map, or null when it has none (imported slides). */
export async function getMap(courseId: string): Promise<CourseMap | null> {
  const res = await fetch(`/api/courses/${courseId}/map`, { cache: "no-store" });
  if (missing(res)) return standin.getMap(courseId);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(String(res.status));
  return json<CourseMap>(res);
}

export const getMe = () => send<Me>("/api/me", { cache: "no-store" }, () => standin.me());
export const signUp = (name: string, email: string, password: string) => send<Me>("/api/account/signup", post({ name, email, password }), () => standin.signUp(name, email));
export const signIn = (email: string, password: string) => send<Me>("/api/account/signin", post({ email, password }), () => standin.signIn(email));
export const signOut = () => send<null>("/api/account/signout", post(), () => { standin.signOut(); return null; });
export const updateMe = (change: { name?: string; avatar?: Me["avatar"] }) =>
  send<Me>("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(change) }, () => standin.updateMe(change));
