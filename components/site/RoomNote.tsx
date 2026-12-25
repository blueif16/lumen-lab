// Tells somebody before they start that today's room is nearly or quite used (lib/budget.ts), so that nobody learns it
// halfway. Nothing at all while there is room, which is nearly always. For the outside pages with something to start on them: a
// strip above the page, which moves down for it, so it covers nothing and scrolls away.
import { headers } from "next/headers";
import type { OwnerId } from "@/lib/account/owner";
import { addressIn, roomFor } from "@/lib/budget";

export async function RoomNote({ who }: { who: OwnerId }) {
  const room = await roomFor({ who, address: addressIn(await headers()) }).catch((e: unknown) => {
    console.error("[budget] couldn't read what room there is:", (e as Error).message); // the page is there without it
    return null;
  });
  if (!room?.words) return null;
  return (
    <p role="status" className="bg-navy px-5 py-3.5 text-center text-[16px] leading-relaxed text-balance text-paper">
      {room.words}
    </p>
  );
}
