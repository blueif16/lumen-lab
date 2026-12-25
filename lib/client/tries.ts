// How each try at a widget's question went, on its way to what this person knows (lib/widgets/answers.ts): sent at once, so
// that a page closed a moment later loses none, and again when it didn't get there. The server knows one that comes twice by
// its time, so sending too often is harmless and losing one isn't.
import type { Try } from "../board/types";

export interface Tried { at: number; answer: Try }

const WAITS_MS = [2000, 10_000, 60_000];
/** Of one request. */
export const MOST_TRIES = 50;

/** `post` sends some, in the order they happened. The result takes the next one. */
export function createTries<T extends Tried>(post: (tries: T[]) => Promise<Response>, later: (f: () => void, ms: number) => unknown = setTimeout): (t: T) => void {
  let waiting: T[] = [];
  let missed = 0;
  function send() {
    const these = waiting.slice(0, MOST_TRIES);
    if (!these.length) return;
    // One that failed waits here with those after it: the first answer has to arrive first.
    const again = () => { if (missed < WAITS_MS.length) later(send, WAITS_MS[missed++]); };
    const settled = () => {
      missed = 0;
      waiting = waiting.filter((t) => !these.includes(t));
    };
    post(these).then((res) => (res.status >= 500 ? again() : settled()), again);
  }
  return (t) => {
    missed = 0;
    waiting.push(t);
    send();
  };
}

/** Sends them to `path`, also from a page that is closing. */
export const postTries = (path: string, body: (tries: Tried[]) => unknown, http: typeof fetch = fetch) => (tries: Tried[]) =>
  http(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body(tries)), keepalive: true });
