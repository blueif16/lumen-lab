import { askerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { addFromCatalog } from "@/lib/ingest/catalog";
import type { ApiError } from "@/lib/types";

/** Adds a catalog course to the asker's "My courses": 201 with `{id}`, or 200 when it was there already. */
export async function POST(request: Request, { params }: RouteContext<"/api/catalog/[slug]">) {
  // Like uploads: only pages of this app may add a course.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return Response.json({ error: copy.error.uploadElsewhere } satisfies ApiError, { status: 403 });
  const result = await addFromCatalog((await params).slug, await askerId(request));
  if ("error" in result) return Response.json({ error: result.error === "unknown" ? copy.error.noCatalog : copy.error.catalogNoSlides } satisfies ApiError, { status: result.error === "unknown" ? 404 : 409 });
  return Response.json({ id: result.id }, { status: result.added ? 201 : 200 });
}
