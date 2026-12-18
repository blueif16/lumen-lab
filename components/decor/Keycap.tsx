// A shortcut, drawn as the key on the keyboard. Every shortcut the app shows looks like this.
import "./decor.css";

const SHOWN: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc", " ": "Space" };

export function Keycap({ k, className }: { /** The key's name, as KeyboardEvent.key has it. */ k: string; className?: string }) {
  return <kbd aria-hidden className={`keycap ${className ?? ""}`}>{SHOWN[k] ?? k.toUpperCase()}</kbd>;
}
