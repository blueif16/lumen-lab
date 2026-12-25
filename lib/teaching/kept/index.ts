// The notes and prepared lessons that come with the app: for the catalog's courses that have their slides (lib/catalog.ts).
// They count more than what a model wrote for the same slide. A slide is known by its title, so one whose title was changed
// goes back to the model's until its lesson here is looked at again (tests/lesson/kept.test.ts holds them against the decks).
import type { PreparedStep, TeachingNotes } from "../types";
import { heart } from "./heart";
import { vlas } from "./vlas";

export interface Kept { title: string; notes: TeachingNotes; lesson: PreparedStep[] }

export const KEPT: Record<string, Kept[]> = { heart, vlas };

const find = (catalog: string | null, title: string) => (catalog && Object.hasOwn(KEPT, catalog) ? KEPT[catalog].find((k) => k.title === title.replace(/\s+/g, " ").trim()) : undefined);
export const keptNotes = (catalog: string | null, title: string): TeachingNotes | null => find(catalog, title)?.notes ?? null;
export const keptLesson = (catalog: string | null, title: string): PreparedStep[] | null => find(catalog, title)?.lesson ?? null;
