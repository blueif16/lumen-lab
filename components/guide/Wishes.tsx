"use client";
// How this student wants to be taught, in their own words. The companion's notes about them are in the same text, so they can
// be read and changed here.
import { useEffect, useId, useRef, useState } from "react";
import { cx } from "@/components/deck/ui";
import { words } from "./words";

/** Buttons that fill the field with a ready-made text. There are none yet: an entry here is all it takes. */
const PERSONAS: { label: string; wishes: string }[] = [];
const LONGEST = 4000;
/** Saved when they stop typing for a moment, and when the panel closes. */
const SAVE_MS = 800;

export function Wishes({ value, onChange }: { value: string; onChange: (wishes: string) => void }) {
  const id = useId();
  const [text, setText] = useState(value);
  // Something came in from outside, like a new note, while nothing was being typed.
  const [known, setKnown] = useState(value);
  if (known !== value) {
    setKnown(value);
    if (text === known) setText(value);
  }
  const save = useRef(() => {});
  useEffect(() => { save.current = () => { if (text !== value) onChange(text); }; });
  useEffect(() => {
    const timer = setTimeout(() => save.current(), SAVE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => () => save.current(), []);

  return (
    <div className="px-2">
      <label htmlFor={id} className="text-sm font-semibold">{words.wishes}</label>
      {PERSONAS.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {PERSONAS.map((p) => (
            <button key={p.label} type="button" aria-pressed={text === p.wishes} onClick={() => setText(p.wishes)}
              className={cx("min-h-8 cursor-pointer rounded-md px-2.5 text-sm font-medium", text === p.wishes ? "bg-you" : "bg-soft hover:bg-line")}>{p.label}</button>
          ))}
        </div>
      )}
      <textarea id={id} value={text} maxLength={LONGEST} placeholder={words.wishesHint} onChange={(e) => setText(e.target.value)} onBlur={() => save.current()}
        // Ruled like a note on paper: these are their own words, and his notes about them.
        className="decor-ruled mt-2 block field-sizing-content max-h-52 min-h-[88px] w-full resize-none rounded-[8px] border-[1.5px] border-ink/25 bg-card px-2.5 py-[7px] text-sm leading-[22px] text-ink placeholder:text-ink-dim focus-visible:outline-ink!" />
      <p className="mt-1.5 text-xs leading-snug text-ink-dim">{words.wishesAbout}</p>
    </div>
  );
}
