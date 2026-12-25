export type Command = "step" | "stepBack" | "previous" | "next" | "parent" | "tree" | "chat" | "ask" | "draw" | "speed" | "fullscreen" | "talk" | "escape"
  /** The play button: he begins to talk through the lesson, or he pauses and goes on. */
  | "play";

const COMMANDS: Record<string, Command> = {
  t: "tree", c: "chat", "/": "ask", d: "draw", s: "speed", f: "fullscreen", v: "talk", p: "play", Escape: "escape",
};
/** Through the lesson, and past it. */
const TEACHING: Record<string, Command> = { ArrowRight: "step", " ": "step", ArrowLeft: "stepBack", ArrowDown: "next", ArrowUp: "previous" };
const SLIDES: Record<string, Command> = { ArrowLeft: "previous", ArrowRight: "next", ArrowUp: "parent" };

/** One table for both places keys come from: the window, and a slide's iframe. In Play, Space does what P does. */
export function commandFor(key: string, teaching: boolean, play = false): Command | null {
  const name = key.length === 1 ? key.toLowerCase() : key;
  const all: Record<string, Command> = { ...COMMANDS, ...(teaching ? TEACHING : SLIDES), ...(play && { " ": "play" }) };
  return Object.hasOwn(all, name) ? all[name] : null;
}

/** A key that's held down goes on through the slides, but one press is one step. */
export const canRepeat = (command: Command | null) => command === "previous" || command === "next" || command === "parent";

/** Keys belong to the text box while someone is typing. Escape still gets out of it. */
export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches("input:not([type=checkbox]), textarea, select"));
}

/** Space presses the button that has the focus, so it can't mean "next" there. */
export const isPressed = (target: EventTarget | null) =>
  target instanceof HTMLElement && !!target.closest("button, a, summary, input, [role=button], [role=treeitem]");
