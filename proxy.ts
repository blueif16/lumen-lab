// Gives every browser our cookie on its first request, so there is always someone (docs/design/accounts.md, "Guests").
// It only makes the token: the guest itself is made by lib/account on the first thing they do. The proxy doesn't touch the
// database, as Next.js advises. It also puts on every page what a browser should refuse to do with it.
import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, cookieOptions, isHttps, isToken, newToken } from "./lib/account/cookie";

/** The exports of every model call with its prompt and answer: ours, on a dev server. A deployed app answers 404. */
const DEV_ONLY = /^\/api\/telemetry\.(csv|jsonl)$/;

/** No other site may show our pages inside its own (a button of ours under a picture of theirs), guess what a file is, or be told which page a link was on. */
function guarded(response: NextResponse) {
  response.headers.set("Content-Security-Policy", "frame-ancestors 'self'");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return response;
}

export function proxy(request: NextRequest) {
  if (process.env.NODE_ENV === "production" && DEV_ONLY.test(request.nextUrl.pathname)) return new NextResponse(null, { status: 404 });
  if (isToken(request.cookies.get(COOKIE)?.value)) return guarded(NextResponse.next());
  const token = newToken();
  // The page or route behind this request sees the new cookie as if the browser had sent it.
  request.cookies.set(COOKIE, token);
  const response = NextResponse.next({ request: { headers: request.headers } });
  response.cookies.set(COOKIE, token, cookieOptions(isHttps(request)));
  return guarded(response);
}

export const config = {
  matcher: [
    // Not: Next's own files, files with an extension (public/, telemetry exports), the pictures inside slides (asked for by a
    // frame with no origin of its own, so without our cookie), sign-in, which sets the cookie itself, listening, which is
    // only for a browser that has the cookie already, and the route the Workflow World calls to run steps
    // (lib/jobs/run.ts), which the proxy would break.
    "/((?!_next/static|_next/image|api/assets/|api/account/|api/voice/|\\.well-known/workflow/|.*\\.[A-Za-z0-9]+$).*)",
    // They end like a file, so the line above leaves them out.
    "/api/telemetry.csv",
    "/api/telemetry.jsonl",
  ],
};
