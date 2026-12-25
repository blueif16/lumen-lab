import { askerId } from "@/lib/account";
import { notNow, pay, payerOf } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { courseOpenTo } from "@/lib/ingest/courses";
import { getCourseMap, startUnit } from "@/lib/roadmap/pipeline";
import { getUnitRows, mayMake } from "@/lib/roadmap/store";
import type { NotToday } from "@/lib/roadmap/types";
import type { ApiError } from "@/lib/types";
import { timed } from "@/lib/timing";

/** Makes unit `n`: 202 when it has started, 429 NotToday before its day, 409 when it isn't the next one, 404 without a map. */
async function handlePOST(request: Request, { params }: RouteContext<"/api/courses/[id]/units/[n]">) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return Response.json({ error: copy.maps.error.elsewhere } satisfies ApiError, { status: 403 });
  const { id, n: raw } = await params;
  const n = Number(raw);
  const who = await askerId(request);
  const map = await courseOpenTo(id, who) ? await getCourseMap(id) : null;
  if (!map) return Response.json({ error: copy.maps.error.noMap } satisfies ApiError, { status: 404 });
  if (!Number.isInteger(n) || n < 1) return Response.json({ error: copy.maps.error.noUnit(raw) } satisfies ApiError, { status: 404 });
  const rows = new Map((await getUnitRows(id)).map((r) => [r.n, r]));
  const units = map.units.map((u) => ({ n: u.n, status: u.status, phase: rows.get(u.n)!.phase, startedAt: rows.get(u.n)!.startedAt }));
  const verdict = mayMake(map, units, n, Date.now());
  if (!verdict.ok) {
    return verdict.status === 429
      ? Response.json({ error: verdict.error, opensAt: verdict.opensAt } satisfies NotToday, { status: 429 })
      : Response.json({ error: verdict.error } satisfies ApiError, { status: verdict.status });
  }
  const no = await pay(payerOf(request, who), "unit");
  if (no) return notNow(no);
  await startUnit(id, n);
  return new Response(null, { status: 202 });
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/courses/:id/units/:n", handlePOST);
