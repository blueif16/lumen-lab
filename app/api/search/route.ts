import type { NextRequest } from "next/server";
import { askerId } from "@/lib/account";
import { search } from "@/lib/roadmap/search";
import { timed } from "@/lib/timing";

/** What's close to `q` among the catalog and the courses (lib/roadmap/types.ts, SearchResult). Fast enough for every key press. */
async function handleGET(request: NextRequest) {
  return Response.json(await search(request.nextUrl.searchParams.get("q") ?? "", await askerId(request)), { headers: { "cache-control": "no-store" } });
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/search", handleGET);
