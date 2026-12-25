// The people who left their email on the front page to hear when Lumen Lab is out. Nothing is sent from here yet:
// scripts/mailing-list.ts prints the addresses.
import { eq } from "drizzle-orm";
import { db, mailingList } from "./db";
import { normalEmail } from "./account/people";

/** Puts the address on the list. One that's there already stays as it is, and nobody is told that it was. */
export const joinMailingList = (email: string, now = Date.now()) =>
  db.insert(mailingList).values({ email: normalEmail(email), createdAt: now }).onConflictDoNothing();

/** Takes the address off the list. Nobody is told whether it was on it. */
export const leaveMailingList = (email: string) => db.delete(mailingList).where(eq(mailingList.email, normalEmail(email)));
