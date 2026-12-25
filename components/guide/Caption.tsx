"use client";
// His words while he says them, in Play: what he has said in full ink, what's still to come lighter. It follows his voice
// word by word (lib/client/speech.ts) and stays where he stopped.
import { Fragment, useEffect, useState } from "react";
import { withHelp } from "@/components/site/withHelp";
import { useSpeech, type Speech } from "@/lib/client/speech";
import { tokensOf } from "@/lib/lesson/timing";
import { copy } from "@/lib/copy";

interface Props {
  text: string;
  /** Its first word, counted in the whole line. A later page of a long step begins further on. */
  offset: number;
  /** lineKey of what he says here. */
  line: string;
  /** How far he got with it before, as the loop has it: the word where he was stopped, or all of it. */
  voiced: number | "done" | undefined;
  speech: Speech;
}

export function Caption({ text, offset, line, voiced, speech }: Props) {
  const now = useSpeech(speech, (s) => (s.key === line ? s.word : null));
  // He goes on at the start of the sentence he was stopped in, so that's where the light words begin.
  const said = now ?? (voiced === "done" ? Infinity : typeof voiced === "number" ? voiced - 1 : -1);
  const tokens = tokensOf(text);
  return (
    <div className="md">
      <p>
        {tokens.map((t, i) => (
          <Fragment key={i}>
            {text.slice(i ? tokens[i - 1].to : 0, t.from)}
            <span data-word={offset + i <= said ? "said" : undefined} className={offset + i <= said ? "text-ink transition-colors duration-150" : "text-ink/40 transition-colors duration-150"}>
              {withHelp(text.slice(t.from, t.to))}
            </span>
          </Fragment>
        ))}
        {text.slice(tokens.at(-1)?.to ?? 0)}
      </p>
    </div>
  );
}

/** At the end of an answer in Play: the seconds until he goes back to the lesson. Any move of theirs stops it, and this with it. */
export function Countdown({ ms }: { ms: number }) {
  const [left, setLeft] = useState(Math.ceil(ms / 1000));
  useEffect(() => {
    const timer = setInterval(() => setLeft((n) => Math.max(1, n - 1)), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span data-countdown className="whitespace-nowrap text-[13px] text-ink-dim">{copy.play.backIn(left)}</span>;
}
