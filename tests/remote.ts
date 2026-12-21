// What the browser drives need to run against a deployed site as well as a dev server (scripts/check-deployed.ts), and the
// mark on the guests they make.
//
// The mark: every browser context asks /api/me once, first, with `x-lumen-check: <run label>`, so the guest made for it keeps
// the label (lib/account/check.ts) and is counted apart from real people (scripts/guests.ts). The label is LUMEN_CHECK when
// this process was given one (check-deployed gives its drives its own, so all of a run's guests share it), otherwise this
// script's name and start time. Only that request carries it: the ones after it come with the cookie of the guest it made.
//
// A Vercel preview is behind Deployment Protection: a browser gets in once it has Vercel's bypass cookie. With
// VERCEL_AUTOMATION_BYPASS_SECRET set (the project's "Protection Bypass for Automation"), the same first request asks for that
// cookie, from our own site only, so the secret never goes to another host (a web picture's, say). Without it, or on a site
// that isn't protected, it asks for nothing more.
import path from "node:path";
import type { APIRequestContext, Browser, BrowserContext, BrowserContextOptions, Page } from "playwright";
import { CHECK_HEADER } from "../lib/account/check";

const SECRET = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const ROOT = path.resolve(import.meta.dirname, "..");
const inRepo = path.relative(ROOT, process.argv[1] ?? "script");
const script = (inRepo.startsWith("..") ? path.basename(inRepo) : inRepo).replace(/\.[cm]?[jt]s$/, "");

/** This run's label, for its guests. Also in LUMEN_CHECK from now on, so the drives it starts carry the same one. */
export const CHECK_RUN = (process.env.LUMEN_CHECK ||= `${script} ${new Date().toISOString().slice(0, 19)}Z`);

/** The headers that let one request through, and set the cookie for the ones after it. */
export const bypassHeaders = (): Record<string, string> =>
  SECRET ? { "x-vercel-protection-bypass": SECRET, "x-vercel-set-bypass-cookie": "samesitenone" } : {};

/** For a request a script sends our site without a context of its own: the run's mark, and the bypass. */
export const siteHeaders = (): Record<string, string> => ({ [CHECK_HEADER]: CHECK_RUN, ...bypassHeaders() });

/** Makes the context's guest now, marked as this run's, and gives the context the bypass cookie when there is a secret. */
export async function letIn(context: BrowserContext | APIRequestContext, base: string): Promise<void> {
  const request = "request" in context ? context.request : context;
  const res = await request.get(`${base}/api/me`, { headers: siteHeaders() }).catch((e: unknown) => e as Error);
  // Not fatal: the drive's own checks say what is wrong with the site. Its guest is then made later, without the mark.
  if (res instanceof Error || !res.ok()) console.warn(`letIn: ${base}/api/me ${res instanceof Error ? res.message.split("\n")[0] : `answered ${res.status()}`}`);
}

/** A page in a context of its own, let in. */
export async function newPage(browser: Browser, base: string, options: BrowserContextOptions = {}): Promise<Page> {
  const context = await browser.newContext(options);
  await letIn(context, base);
  return context.newPage();
}
