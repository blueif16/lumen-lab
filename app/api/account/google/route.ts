import { isHttps } from "@/lib/account/cookie";
import { flowCookie, googleClient, redirectTo, safeBack, startFlow, withFailed } from "@/lib/account/google";
import { fromElsewhere, refuse } from "@/lib/account/http";
import { copy } from "@/lib/copy";

/**
 * ?back=/path → to Google's sign-in, which sends the browser to ./callback. What we told Google (the state, the nonce and
 * the PKCE verifier) waits in a cookie that only the two Google routes see, for ten minutes.
 */
export function GET(request: Request) {
  if (fromElsewhere(request)) return refuse(403, copy.account.elsewhere);
  const url = new URL(request.url);
  const back = safeBack(url.searchParams.get("back"));
  const client = googleClient();
  if (!client) {
    console.error("Sign in with Google: GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is not set");
    return redirectTo(new URL(withFailed(back), url.origin));
  }
  const { url: to, flow } = startFlow(client, url.origin, back);
  return redirectTo(to, flowCookie(flow, isHttps(request)));
}
