// What the browser drives need to run against a deployed site as well as a dev server (scripts/check-deployed.ts).
//
// A Vercel preview is behind Deployment Protection: a browser gets in once it has Vercel's bypass cookie. With
// VERCEL_AUTOMATION_BYPASS_SECRET set (the project's "Protection Bypass for Automation"), each browser context asks for that
// cookie once, from our own site only, so the secret never goes to another host (a web picture's, say). Without it, or on a
// site that isn't protected, this does nothing.
import type { APIRequestContext, Browser, BrowserContext, BrowserContextOptions, Page } from "playwright";

const SECRET = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

/** The headers that let one request through, and set the cookie for the ones after it. */
export const bypassHeaders = (): Record<string, string> =>
  SECRET ? { "x-vercel-protection-bypass": SECRET, "x-vercel-set-bypass-cookie": "samesitenone" } : {};

/** Gives the context the bypass cookie for `base`, when there is a secret. */
export async function letIn(context: BrowserContext | APIRequestContext, base: string): Promise<void> {
  if (!SECRET) return;
  const request = "request" in context ? context.request : context;
  await request.get(`${base}/`, { headers: bypassHeaders() });
}

/** A page in a context of its own, let in. */
export async function newPage(browser: Browser, base: string, options: BrowserContextOptions = {}): Promise<Page> {
  const context = await browser.newContext(options);
  await letIn(context, base);
  return context.newPage();
}
