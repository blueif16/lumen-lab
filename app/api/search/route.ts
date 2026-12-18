import type { NextRequest } from "next/server";
import { askerId } from "@/lib/account";
import { search } from "@/lib/roadmap/search";

/** What's close to `q` among the catalog and the courses (lib/roadmap/types.ts, SearchResult). Fast enough for every key press. */
export function GET(request: NextRequest) {
  return Response.json(search(request.nextUrl.searchParams.get("q") ?? "", askerId(request)), { headers: { "cache-control": "no-store" } });
}
