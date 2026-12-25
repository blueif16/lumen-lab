// What the account routes share: the checks on what comes in, and answers that carry the cookie.
import { z } from "zod";
import { copy } from "../copy";
import type { ApiError } from "../types";
import { isHttps, setCookie } from "./cookie";
import { PASSWORD } from "./password";
import { AVATAR_PRESETS, toMe } from "./people";
import type { Me } from "./types";

const words = copy.account;

/** A form can be posted from any website without asking first, so only pages of this app may sign in or change the person. */
export const fromElsewhere = (request: Request) => {
  const site = request.headers.get("sec-fetch-site");
  return !!site && site !== "same-origin" && site !== "none";
};

export const refuse = (status: number, error: string) =>
  Response.json({ error } satisfies ApiError, { status, headers: { "Cache-Control": "no-store" } });

/** The person as the pages see them, and the new cookie when there is one. Never cached: it's about this browser. */
export function answerWith(person: Me, request: Request, token?: string, status = 200): Response {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (token) headers.append("Set-Cookie", setCookie(token, isHttps(request)));
  return Response.json(toMe(person), { status, headers }); // only what the pages may know, whatever else came along
}

const name = z.string().trim().min(1, words.needName).max(60, words.needName);
export const email = z.string().trim().max(254, words.badEmail).pipe(z.email(words.badEmail));

export const signUpSchema = z.object({
  name,
  email,
  password: z.string().min(PASSWORD.min, words.shortPassword(PASSWORD.min)).max(PASSWORD.max, words.longPassword(PASSWORD.max)),
});

export const signInSchema = z.object({
  email: z.string().trim().min(1, words.wrong).max(254, words.wrong),
  password: z.string().min(1, words.wrong).max(PASSWORD.max, words.wrong),
});

export const changeSchema = z.object({
  name: z.string().trim().max(60, words.badName).nullable().optional(),
  avatar: z.object({
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, words.badAvatar),
    preset: z.string().refine((p) => AVATAR_PRESETS.includes(p), words.badAvatar).nullable(),
  }, { error: words.badAvatar }).optional(),
});

/** The first problem with a body, in words for the person; `fallback` when the body isn't even an object. */
export const firstProblem = (error: z.ZodError, fallback: string) =>
  error.issues.find((i) => i.path.length > 0)?.message ?? fallback;
