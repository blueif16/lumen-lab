// What he says when he can't answer or explain (lib/client/away.ts, lib/budget.ts) is in no lesson. The page shows it by itself,
// and he says it with his voice all the same: somebody who listens would hear nothing just when something is wrong.
import { isRefusalWords } from "./budget";
import { copy } from "./copy";

const away = new Set<string>(Object.values(copy.away));

/** One of our own fixed lines, word for word. Nobody can have any other words spoken with our key, and these are recorded once for everybody. */
export const isOwnLine = (text: string): boolean => away.has(text) || isRefusalWords(text);
