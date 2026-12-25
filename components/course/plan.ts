import * as site from "@/components/site/api";
import { copy } from "@/lib/copy";
import { api } from "./ui";
import type { Failure, Plan } from "./words";

/**
 * The course map, and why it couldn't be planned if it failed: the map's own `error` is what they were told then, which wasn't
 * always so (./failed.ts). No map: imported slides. Throws when it can't be reached.
 */
export async function readPlan(courseId: string): Promise<Plan> {
  const map = await site.getMap(courseId);
  if (map?.status !== "failed") return { map, why: null };
  const why = await api<Failure | null>(`/api/maps/${courseId}/again`, { cache: "no-store" }).catch(() => null);
  return { map, why: why ?? { fault: "ours", error: map.error ?? copy.maps.error.planFailed, topic: null } };
}
