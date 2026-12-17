// The small buttons around the companion. To change them, change this list: every entry has to work on every slide and in
// every game.
import type { Talk } from "@/lib/client/talk";
import type { Preset } from "@/lib/types";
import { pressTalk } from "./Listening";
import { words } from "./words";

export interface AroundContext {
  /** Opens the question box, or closes it. */
  openBox: () => void;
  voice: Talk;
  /** Asks about the whole slide, the same way as typing it. */
  say: (what: { preset: Preset } | { question: string }) => void;
}
export interface AroundButton {
  label: string;
  /** The key that does the same. */
  shortcut?: string;
  /** It listens while this one is on. */
  isTalk?: true;
  run: (c: AroundContext) => void;
}

export const AROUND: AroundButton[] = [
  { label: words.askMe, shortcut: "/", run: (c) => c.openBox() },
  { label: words.talk, shortcut: "V", isTalk: true, run: (c) => pressTalk(c.voice) },
  { label: words.simpler, run: (c) => c.say({ preset: "simpler" }) },
  { label: words.stuck, run: (c) => c.say({ question: words.stuckAsked }) },
];
