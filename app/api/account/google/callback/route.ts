import { isHttps, setCookie, tokenFrom } from "@/lib/account/cookie";
import { clearFlowCookie, exchangeCode, flowFrom, googleClient, redirectTo, verifyIdToken, withFailed } from "@/lib/account/google";
import { signInWithGoogle } from "@/lib/account/people";

/**
 * Google sends the browser here with ?code and ?state. The state must be the one our start kept in its cookie (so nobody
 * can sign this browser in to their own account), the code is traded for an ID token with our PKCE verifier, and the token
 * is checked before anything is done with it. Then lib/account/people.ts signs the browser in, and it goes back to the page
 * it came from: signed in, or with ?signin=failed. Pressing Cancel at Google just goes back.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const secure = isHttps(request);
  const flow = flowFrom(request);
  const back = flow?.back ?? "/";
  const to = (path: string, ...cookies: string[]) => redirectTo(new URL(path, url.origin), clearFlowCookie(secure), ...cookies);

  if (url.searchParams.get("error") === "access_denied") return to(back);
  const client = googleClient();
  const code = url.searchParams.get("code");
  if (!client || !flow || !code || url.searchParams.get("state") !== flow.state) {
    console.error("Sign in with Google: refused the callback", { client: !!client, flow: !!flow, code: !!code, error: url.searchParams.get("error") });
    return to(withFailed(back));
  }
  try {
    const idToken = await exchangeCode(client, code, flow.verifier, url.origin);
    const profile = await verifyIdToken(idToken, { clientId: client.id, nonce: flow.nonce });
    const result = await signInWithGoogle(profile, tokenFrom(request));
    if (result === "conflict") return to(withFailed(back));
    return to(back, setCookie(result.token, secure));
  } catch (e) {
    console.error("Sign in with Google failed", e);
    return to(withFailed(back));
  }
}
