import type { Metadata } from "next";
import { Suspense } from "react";
import type { WidgetSpec } from "@/lib/board/types";
import { resolveImage } from "@/lib/images/resolve";
import { DevImage } from "./DevImage";
import { DEV_BOARD, DEV_SESSION, ensureDevSession, SHOWN } from "./specs";

export const metadata: Metadata = { title: "Pictures on the board" };

/** Each picture in the place the guide gives it, in columns and rows (lib/images/guide.ts). */
const PLACES: { w: number; h: number }[] = [{ w: 8, h: 14 }, { w: 4, h: 12 }];
/** A web picture's shape isn't known: the guide's w 4, h 14. */
const WEB_PLACE = { w: 4, h: 14 };

/** Makes or finds it, and says how long that took on this load. */
async function make(spec: WidgetSpec): Promise<{ spec: WidgetSpec; note: string; failed?: boolean }> {
  const t0 = performance.now();
  try {
    const made = await resolveImage(spec, { sessionId: DEV_SESSION, boardId: DEV_BOARD });
    return { spec: made, note: `resolved in ${((performance.now() - t0) / 1000).toFixed(1)} s on this load` };
  } catch (e) {
    return { spec, note: `failed: ${(e as Error).message}`, failed: true };
  }
}

async function Made({ spec, place }: { spec: WidgetSpec; place: { w: number; h: number } }) {
  const out = await make(spec);
  return <DevImage spec={out.spec} place={place} note={out.note} failed={out.failed} />;
}

/**
 * Two generated pictures and the web ones (searched, and by address), through resolveImage and shown in ImageWidget. Asking
 * again for a generated picture the session has is free, so after the first load (or tests/images/real-run.ts) that costs
 * nothing. Not in production: a page anyone can open must not spend credits.
 */
export default async function ImagesPage() {
  if (process.env.NODE_ENV === "production") return <main className="p-8">Only on a dev server.</main>;
  await ensureDevSession();
  return (
    <main className="min-h-screen bg-[#f4f3ee] p-6">
      <h1 className="mb-1 text-xl font-semibold">Pictures on the board</h1>
      <p className="mb-4 text-sm text-[#5c6b63]">Each in a box of the size the guide gives it, at 100 px a column and 40 px a row.</p>
      <div className="flex max-w-[1240px] flex-wrap items-start gap-5">
        {SHOWN.map((spec, i) => (
          <Suspense key={spec.title} fallback={<DevImage spec={spec} place={PLACES[i] ?? WEB_PLACE} note="making…" />}>
            <Made spec={spec} place={PLACES[i] ?? WEB_PLACE} />
          </Suspense>
        ))}
      </div>
    </main>
  );
}
