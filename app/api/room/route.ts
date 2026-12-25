import { askerId } from "@/lib/account";
import { payerOf, roomFor } from "@/lib/budget";
import { respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

/** `words`: what to tell them before they start, when today's room is nearly or quite used. null: there's room. */
export interface RoomWords { words: string | null }

/** For the front page, which is made once for everybody. The other pages read it while they're made (components/site/RoomNote.tsx). */
const handleGET = (request: Request) => respond(async () => ({ words: (await roomFor(payerOf(request, await askerId(request)))).words }) satisfies RoomWords);

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/room", handleGET);
