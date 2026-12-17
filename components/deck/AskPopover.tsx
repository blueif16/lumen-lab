"use client";
import { useLayoutEffect, useRef, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import { copy } from "@/lib/copy";
import type { OutputKind } from "@/lib/client/session-store";
import { outputOf } from "@/lib/client/session-store";
import { PRESET_OUTPUT } from "@/lib/interactions";
import { PRESETS, type Format, type Preset, type Selection } from "@/lib/types";
import { Beside } from "./Beside";
import { OutputIcon, TONE } from "./OutputIcon";
import type { Size } from "./place";
import { Button, cx } from "./ui";

/** The chips by what they give back, in the order the kinds first come up. */
const GROUPS = PRESETS.reduce<{ kind: OutputKind; presets: Preset[] }[]>((groups, p) => {
  const { kind } = PRESET_OUTPUT[p];
  const group = groups.find((g) => g.kind === kind);
  if (group) group.presets.push(p);
  else groups.push({ kind, presets: [p] });
  return groups;
}, []);

interface Props {
  stage: Size;
  selection: Selection;
  draft: string;
  /** Formats that are switched off. A chip for one of them gives the nearest one that's on. */
  off?: Format[];
  onDraft: (text: string) => void;
  onAsk: (preset: Preset | null, question: string | null) => void;
  /** Where the keyboard goes when the box closes and what opened it is gone. */
  home: RefObject<HTMLElement | null>;
}

export function AskPopover({ stage, selection, draft, off = [], onDraft, onAsk, home }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const typed = draft.trim();
  const placeholder = { slide: copy.ask.placeholderSlide, drawing: copy.ask.placeholderDrawing, region: copy.ask.placeholder, text: copy.ask.placeholder }[selection.kind];

  useLayoutEffect(() => {
    const opener = document.activeElement;
    const box = form.current!;
    const fallback = home.current;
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

  return (
    <Beside stage={stage} bbox={selection.bbox} width={436} role="dialog" className="card-in"
      aria-label={placeholder}>
      <form ref={form} onSubmit={(e: FormEvent) => { e.preventDefault(); submit(null); }}>
        <div className="flex items-end gap-2 p-2.5 pl-4">
          <TextBox ref={input} value={draft} onChange={onDraft} onEnter={() => submit(null)}
            placeholder={placeholder} />
          <Button type="submit" look="ask" disabled={!typed}>{copy.ask.submit}</Button>
        </div>
        <div onKeyDown={walk} className="@container">
          {GROUPS.map(({ kind, presets }) => (
            <div key={kind} className="grid gap-1.5 @min-[430px]:grid-cols-[1fr_auto] border-t border-line p-2.5">
              {presets.map((p) => {
                const gives = outputOf(p, off);
                return <Button key={p} onClick={() => submit(p)} look={gives} className="whitespace-nowrap" icon={<span className={cx("grid h-6 w-8 place-items-center rounded", TONE[gives].fill)}><OutputIcon kind={gives} size={18} /></span>}>{copy.presets[p]}</Button>;
              })}
            </div>
          ))}
        </div>
      </form>
    </Beside>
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
