import { askerId } from "@/lib/account";
import { linesFor } from "@/components/course/news";
import { resumeMaps } from "@/lib/roadmap/pipeline";
import { timed } from "@/lib/timing";

/** More cards than a page waits for. */
const MOST = 100;

/** `?of=c_1,c_2` → the line each of these courses has on its card now, by its id. One they may not see, or that is gone, is left out. For a page that waits (components/course/KeepUp.tsx). */
async function handleGET(request: Request) {
  const ids = (new URL(request.url).searchParams.get("of") ?? "").split(",").filter(Boolean).slice(0, MOST);
  await resumeMaps(); // one that was cut off is taken up again, or says that it failed
  return Response.json(await linesFor(ids, await askerId(request)), { headers: { "cache-control": "no-store" } });
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/courses/news", handleGET);
