export type Command = "previous" | "next" | "parent" | "tree" | "chat" | "ask" | "draw" | "speed" | "fullscreen" | "escape";

const COMMANDS: Record<string, Command> = {
  ArrowLeft: "previous", ArrowRight: "next", ArrowUp: "parent",
  t: "tree", c: "chat", "/": "ask", d: "draw", s: "speed", f: "fullscreen", Escape: "escape",
};

/** One table for both places keys come from: the window, and a slide's iframe. */
export function commandFor(key: string): Command | null {
  const name = key.length === 1 ? key.toLowerCase() : key;
  return Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
}

/** Keys belong to the text box while someone is typing. Escape still gets out of it. */
export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"));
}
