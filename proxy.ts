// Gives every browser our cookie on its first request, so there is always someone (docs/design/accounts.md, "Guests").
// It only makes the token: the guest itself is made by lib/account when a page or route first asks who it is. The proxy
// doesn't touch the database, as Next.js advises.
import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, cookieOptions, isHttps, isToken, newToken } from "./lib/account/cookie";

export function proxy(request: NextRequest) {
  if (isToken(request.cookies.get(COOKIE)?.value)) return NextResponse.next();
  const token = newToken();
  // The page or route behind this request sees the new cookie as if the browser had sent it.
  request.cookies.set(COOKIE, token);
  const response = NextResponse.next({ request: { headers: request.headers } });
  response.cookies.set(COOKIE, token, cookieOptions(isHttps(request)));
  return response;
}

export const config = {
  matcher: [
    // Not: Next's own files, files with an extension (public/, telemetry exports), the pictures inside slides (asked for by a
    // frame with no origin of its own, so without our cookie), and sign-in, which sets the cookie itself.
    "/((?!_next/static|_next/image|api/assets/|api/account/|.*\\.[A-Za-z0-9]+$).*)",
  ],
};
