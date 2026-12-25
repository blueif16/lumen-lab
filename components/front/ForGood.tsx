"use client";
// Takes one thing away for good: a saved thing, a question he remembers. It asks once, where it stands. What keeps the thing
// comes to the place of the button they pressed, so a double click takes nothing away.
import { useState } from "react";
import { WORDS } from "@/app/privacy/words";
import { api, Refused, whyNot } from "@/components/course/ui";
import "./courses.css";

const words = WORDS.remove;

export function ForGood({ url, about, press = words.press, onGone }: {
  /** Where the DELETE goes. */
  url: string;
  /** The id of what names the thing, for whoever hears the page. */
  about: string;
  press?: string;
  /** It's gone, also when it was gone already. */
  onGone: () => void;
}) {
  /** "back": it has asked, and the button they pressed is there again. */
  const [state, setState] = useState<"idle" | "asking" | "working" | "back">("idle");
  const [why, setWhy] = useState<string | null>(null);
  const yes = async () => {
    setState("working");
    try {
      await api(url, { method: "DELETE" });
    } catch (e) {
      // 404: another tab was first.
      if (!(e instanceof Refused && e.status === 404)) { setWhy(whyNot(e, words.failed)); return setState("back"); }
    }
    onGone();
  };
  return (
    <span className="c-acts">
      {state === "idle" || state === "back" ? <button type="button" aria-describedby={about} autoFocus={state === "back"} onClick={() => { setWhy(null); setState("asking"); }}>{press}</button> : (
        <span role="group" aria-labelledby={about} data-asking onKeyDown={(e) => { if (e.key === "Escape" && state === "asking") setState("back"); }}>
          <button type="button" disabled={state === "working"} onClick={yes}>{words.sure}</button>
          <button type="button" autoFocus disabled={state === "working"} onClick={() => setState("back")}>{words.keep}</button>
        </span>
      )}
      {why && <span role="alert">{why}</span>}
    </span>
  );
}
