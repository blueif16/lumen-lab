"use client";
// The one box to type in. It's part of the companion's bubble: for a question about the whole slide or about anything selected
// on it, and for the student's own words when the companion has asked for them.
import { useLayoutEffect, useRef, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import { copy } from "@/lib/copy";
import type { OutputKind } from "@/lib/client/session-store";
import { outputOf } from "@/lib/client/session-store";
import { PRESET_OUTPUT } from "@/lib/interactions";
import { PRESETS, type Format, type Preset, type Selection } from "@/lib/types";
import { OutputIcon, TONE } from "@/components/deck/OutputIcon";
import { isTyping } from "@/components/deck/keys";
import { Button, cx, Icon } from "@/components/deck/ui";
import type { Talk } from "@/lib/client/talk";
import { pressTalk, useTalk } from "./Listening";
import { words } from "./words";

/** The chips by what they give back, in the order the kinds first come up. */
const GROUPS = PRESETS.reduce<{ kind: OutputKind; presets: Preset[] }[]>((groups, p) => {
  const { kind } = PRESET_OUTPUT[p];
  const group = groups.find((g) => g.kind === kind);
  if (group) group.presets.push(p);
  else groups.push({ kind, presets: [p] });
  return groups;
}, []);

interface Props {
  /** null: it has asked them something. There's nothing to choose then, only their own words. */
  selection: Selection | null;
  draft: string;
  voice: Talk;
  /** Formats that are switched off. A chip for one of them gives the nearest one that's on. */
  off?: Format[];
  onDraft: (text: string) => void;
  onAsk: (preset: Preset | null, question: string | null) => void;
  /** The arrow keys, as long as there's nothing typed that they could move through. */
  onArrow?: (to: "next" | "back") => void;
  /** Where the keyboard goes when the box closes and what opened it is gone. */
  home: RefObject<HTMLElement | null>;
  /** Its own words for the empty box, where the usual ones don't fit (the board). */
  placeholder?: string;
}

export function AskBox({ selection, draft, voice, off = [], onDraft, onAsk, onArrow, home, placeholder: own }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const typed = draft.trim();
  const listening = useTalk(voice, (s) => s.on);
  const placeholder = !selection ? own ?? words.yourWords : { slide: copy.ask.placeholderSlide, drawing: copy.ask.placeholderDrawing, region: copy.ask.placeholder, text: copy.ask.placeholder }[selection.kind];

  useLayoutEffect(() => {
    const opener = document.activeElement;
    const box = form.current!;
    const fallback = home.current;
    // It comes up by itself when it's for an answer. Whoever is typing somewhere else goes on there.
    if (isTyping(opener)) return;
    input.current!.focus({ preventScroll: true });
    input.current!.select(); // words left from a question that was never sent: typing replaces them
    return () => {
      if (!box.contains(document.activeElement)) return;
      // Back to the button that opened it. A selection was made inside a slide, so then it's the deck.
      const back = opener instanceof HTMLElement && opener.isConnected && opener.matches("button") ? opener : fallback;
      back?.focus({ preventScroll: true });
    };
  }, [home]);

  const submit = (preset: Preset | null) => {
    if (preset || typed) onAsk(preset, typed || null);
  };

  /** Arrow keys walk through the chips, so they don't change the slide underneath. */
  const walk = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const chips = [...e.currentTarget.querySelectorAll("button")];
    const i = chips.indexOf(document.activeElement as HTMLButtonElement);
    chips[(i + step + chips.length) % chips.length].focus();
  };

  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (selection || draft || e.nativeEvent.isComposing) return;
    const to = ({ ArrowRight: "next", ArrowLeft: "back" } as const)[e.key];
    if (e.key === "Escape") home.current?.focus({ preventScroll: true });
    else if (to && onArrow) onArrow(to);
    else return;
    e.preventDefault();
  };

  return (
    <div role={selection ? "dialog" : "group"} data-own-words={!selection || undefined} aria-label={placeholder} onKeyDown={onKey}>
      <form ref={form} onSubmit={(e: FormEvent) => { e.preventDefault(); submit(null); }}>
        <div className="flex items-end gap-1.5 p-2.5 pl-4">
          <TextBox ref={input} value={draft} onChange={onDraft} onEnter={() => submit(null)}
            placeholder={placeholder} />
          <button type="button" aria-pressed={listening} aria-label={listening ? words.stopTalking : words.talk} title={listening ? words.stopTalking : words.talk} onClick={() => pressTalk(voice)}
            className={cx("grid size-9 shrink-0 cursor-pointer place-items-center rounded-md", listening ? "bg-you text-ink" : "text-ink-dim hover:bg-soft hover:text-ink")}><Icon name="mic" /></button>
          <Button type="submit" look="ask" disabled={!typed}>{selection ? copy.ask.submit : copy.chat.send}</Button>
        </div>
        {selection && <div onKeyDown={walk} className="@container">
          {GROUPS.map(({ kind, presets }) => (
            <div key={kind} className="grid gap-1.5 @min-[430px]:grid-cols-[1fr_auto] border-t border-line p-2.5">
              {presets.map((p) => {
                const gives = outputOf(p, off);
                return <Button key={p} onClick={() => submit(p)} look={gives} className="whitespace-nowrap" icon={<span className={cx("grid h-6 w-8 place-items-center rounded", TONE[gives].fill)}><OutputIcon kind={gives} size={18} /></span>}>{copy.presets[p]}</Button>;
              })}
            </div>
          ))}
        </div>}
      </form>
    </div>
  );
}

interface TextBoxProps {
  ref?: RefObject<HTMLTextAreaElement | null>;
  value: string;
  placeholder: string;
  onChange: (text: string) => void;
  onEnter: () => void;
}
/** Grows with the text. Enter sends and Shift+Enter starts a new line; Enter that picks a word in an IME does neither. */
export function TextBox({ ref, value, placeholder, onChange, onEnter }: TextBoxProps) {
  return (
    <textarea ref={ref} rows={1} value={value} placeholder={placeholder} aria-label={placeholder} maxLength={2000}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onEnter();
      }}
      className="quiet-focus field-sizing-content max-h-36 min-h-9 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-6 text-ink placeholder:text-ink-dim" />
  );
}
