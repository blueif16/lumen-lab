import type { NextRequest } from "next/server";
import { search } from "@/lib/roadmap/search";

/** What's close to `q` among the catalog and the courses (lib/roadmap/types.ts, SearchResult). Fast enough for every key press. */
export function GET(request: NextRequest) {
  return Response.json(search(request.nextUrl.searchParams.get("q") ?? ""), { headers: { "cache-control": "no-store" } });
}
