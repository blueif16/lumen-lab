"use client";
// The help words under a box while somebody types that they're in danger (lib/danger.ts). Between two words a sentence can be
// clear, unclear and clear again ("my dad hits me", "my dad hits me a", "my dad hits me at home"), so what stands under the box
// doesn't follow every key. It comes a moment after the last one, like everything the box looks up, and goes only once what they
// have written has said something else for a while.
import { useEffect, useState } from "react";
import { helpFor, type Help, type HelpLanguage } from "@/lib/danger";
import { helpIn } from "@/lib/roadmap/help";

/** So long after the last key what stands under the box follows what is in it. An emptied box has nothing under it. */
export const helpWaits = (text: string, language: HelpLanguage | null): number => (language ? 160 : text.trim() ? 700 : 0);

/** `help`: what stands under the box. `danger`: nothing is looked up or planned now, also in the moment before the words stand there. */
export function useHelp(text: string): { help: Help | null; danger: boolean } {
  const language = helpFor(text)?.language ?? null;
  const [shown, setShown] = useState(language);
  useEffect(() => {
    if (shown === language) return;
    const timer = setTimeout(() => setShown(language), helpWaits(text, language));
    return () => clearTimeout(timer);
  }, [text, shown, language]);
  const help = shown && text.trim() ? { language: shown, ...helpIn(shown) } : null;
  return { help, danger: !!language || !!help };
}
