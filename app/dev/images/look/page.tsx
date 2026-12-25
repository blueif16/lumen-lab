import type { Metadata } from "next";
import Link from "next/link";
import { resolveImage } from "@/lib/images/resolve";
import { DEV_BOARD, DEV_SESSION, ensureDevSession } from "../specs";
import { HALVES, PICTURES } from "./pictures";
import { Pictures } from "./Pictures";

export const metadata: Metadata = { title: "Pictures to look into" };

const BOXES = [{ w: 420, h: 360, scale: 1 }, { w: 700, h: 450, scale: 1 }, { w: 1200, h: 750, scale: 1 }, { w: 800, h: 560, scale: 0.6 }];

/**
 * Every way a picture can be looked into (docs/design/picture.md), in the box of ?box=0 to 3, all of them or ?only=<name>.
 * One is a generated picture of the dev session, free once it's there; not in production, where a visit must not spend credits.
 */
export default async function LookPage({ searchParams }: { searchParams: Promise<{ box?: string; only?: string }> }) {
  if (process.env.NODE_ENV === "production") return <main className="p-8">Only on a dev server.</main>;
  const { box: n, only } = await searchParams;
  const box = BOXES[Number(n)] ?? BOXES[1];
  await ensureDevSession();
  const wanted = (name: string) => !only || only === name;
  const halves = wanted("halves") ? await resolveImage(HALVES, { sessionId: DEV_SESSION, boardId: DEV_BOARD }).catch((e: Error) => (console.warn(`[dev/images/look] ${e.message}`), null)) : null;
  const pictures = [...Object.entries(PICTURES).map(([name, spec]) => ({ name, spec })), ...(halves ? [{ name: "halves", spec: halves }] : [])].filter((p) => wanted(p.name));
  return (
    <main className="min-h-screen p-8">
      <header className="mb-6 flex flex-wrap items-baseline gap-4 text-sm">
        <h1 className="text-xl font-semibold">Pictures to look into</h1>
        {BOXES.map((b, i) => <Link key={i} href={`?box=${i}${only ? `&only=${only}` : ""}`} className={b === box ? "font-semibold" : "text-ink-dim underline"}>{b.w} × {b.h}{b.scale !== 1 && `, drawn at ${b.scale}`}</Link>)}
      </header>
      <Pictures key={`${n}`} pictures={pictures} box={box} />
    </main>
  );
}
