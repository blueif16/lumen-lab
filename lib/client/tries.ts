// How each try at a widget's question went, on its way to what this person knows (lib/widgets/answers.ts): sent at once, so
// that a page closed a moment later loses none, and again when it didn't get there. The server knows one that comes twice by
// its time, so sending too often is harmless and losing one isn't.
import type { Try } from "../board/types";

export interface Tried { at: number; answer: Try }

/** How long it waits before it sends them again, the last one as often as it takes: also after a train ride without a net. */
const WAITS_MS = [2000, 10_000, 60_000];
/** Of one request. */
export const MOST_TRIES = 50;
/** What a page may still send while it closes is 64 KB in all; more than that goes only while the page is there. */
const CLOSING_BYTES = 60_000;

/** `post` sends some, in the order they happened. The result takes the next one. */
export function createTries<T extends Tried>(post: (tries: T[]) => Promise<Response>, later: (f: () => void, ms: number) => unknown = setTimeout): (t: T) => void {
  let waiting: T[] = [];
  let missed = 0;
  /** Of the times it set to send them again only the newest counts. */
  let turn = 0;
  /** Back online, it doesn't wait for that. */
  const wake = () => send();
  function send() {
    turn++;
    const these = waiting.slice(0, MOST_TRIES);
    if (!these.length) return;
    // One that failed waits here with those after it: the first answer has to arrive first.
    const again = () => {
      const mine = ++turn;
      later(() => { if (mine === turn) send(); }, WAITS_MS[Math.min(missed++, WAITS_MS.length - 1)]);
      globalThis.addEventListener?.("online", wake, { once: true });
    };
    const settled = () => {
      missed = 0;
      waiting = waiting.filter((t) => !these.includes(t));
      if (these.length === MOST_TRIES) send(); // and those that didn't fit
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
export const postTries = (path: string, body: (tries: Tried[]) => unknown, http: typeof fetch = fetch) => (tries: Tried[]) => {
  const said = JSON.stringify(body(tries));
  return http(path, { method: "POST", headers: { "content-type": "application/json" }, body: said, keepalive: new TextEncoder().encode(said).length < CLOSING_BYTES });
};
