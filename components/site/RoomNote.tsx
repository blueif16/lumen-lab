// Tells somebody before they start that today's room is nearly or quite used (lib/budget.ts), so that nobody learns it
// halfway. Nothing at all while there is room, which is nearly always. For the outside pages with something to start on them.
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
    <p role="status" className="fixed inset-x-4 bottom-5 z-40 mx-auto w-fit max-w-xl rounded-[20px] bg-navy px-6 py-4 text-[16px] leading-relaxed text-paper shadow-[0_18px_40px_-14px_rgb(21_24_58/0.4)]">
      {room.words}
    </p>
  );
}
