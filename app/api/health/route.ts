import { isAway, modelAway, readServices, SERVICES, type ServiceName, type ServiceState } from "@/lib/service";
import { timed } from "@/lib/timing";

export interface Health {
  /** The model works. Everything else can be away and the lessons go on. */
  ok: boolean;
  /** "unknown": never called since we keep count. Times are ISO. */
  services: Record<ServiceName, { state: ServiceState | "unknown"; since: string | null; lastWorked: string | null }>;
}
const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : null);

/**
 * How each service we need is doing (lib/service.ts). 200 when the model works and 503 when it doesn't, so that any uptime
 * monitor can watch it; `?for=page` is always 200, for our own pages (lib/client/away.ts). While the model is away, asking
 * here is also how it's found to work again. States only: no names of providers, no messages, no keys.
 */
async function handleGET(request: Request) {
  const why = await modelAway();
  const found = await readServices();
  const services = Object.fromEntries(SERVICES.map((name) => {
    const s = found[name];
    return [name, { state: s?.state ?? "unknown", since: iso(s?.since), lastWorked: iso(s?.lastWorked) }];
  })) as Health["services"];
  // What the check has just found may still be on its way to the database.
  if (why ? !isAway(found.model?.state) : isAway(found.model?.state)) services.model.state = why ?? "working";
  const status = why && new URL(request.url).searchParams.get("for") !== "page" ? 503 : 200;
  return Response.json({ ok: !why, services } satisfies Health, { status, headers: { "cache-control": "no-store" } });
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/health", handleGET);
