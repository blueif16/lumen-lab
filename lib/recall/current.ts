// What he knows about the learner while one lesson is being asked for. The lessons route reads it before anything starts and
// the lesson's prompt picks it up from here (lessonUser), so the code in between doesn't have to pass it on.
import { AsyncLocalStorage } from "node:async_hooks";

const g = globalThis as unknown as { __lumenLearner?: AsyncLocalStorage<string> };
const store = (g.__lumenLearner ??= new AsyncLocalStorage<string>());

export const withLearner = <T>(note: string, work: () => T): T => store.run(note, work);
export const learnerNow = (): string => store.getStore() ?? "";
