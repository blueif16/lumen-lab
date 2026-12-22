// Whose rows are whose (docs/design/accounts.md, "Who sees what").
//
// Courses, study sessions and settings have an owner: a person's id. A row without one (null) is the install's own: made
// before accounts existed, or by a script. Everyone sees those, as before accounts, and the first account that signs up
// takes them all (claimUnowned in ./people.ts). Catalog courses stay without an owner for good: they are one course for
// everyone, and the shelf says whose collection they are in.
import { eq, isNull, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db, first, users, type Executor } from "../db";

/** A person's id, or null for whoever asks without a cookie: only scripts and tests, because the proxy gives every browser one. */
export type OwnerId = string | null;

/** Rows `who` may see: their own, and the install's own. */
export const visibleTo = (column: PgColumn, who: OwnerId): SQL => (who ? or(eq(column, who), isNull(column))! : isNull(column));

/** Rows that are `who`'s and nobody else's: without the install's own, which every visitor would share. */
export const ownedBy = (column: PgColumn, who: OwnerId): SQL => (who ? eq(column, who) : isNull(column));

/** Whether a row with this owner is open to `who`. */
export const canSee = (owner: OwnerId, who: OwnerId) => owner === null || owner === who;

/** At least one person has signed up on this install. Until then the install's own settings are everyone's. */
export const hasAccounts = async (ex: Executor = db) => !!(await first(ex.select({ id: users.id }).from(users).where(eq(users.guest, false)).limit(1)));
