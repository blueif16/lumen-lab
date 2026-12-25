"use client";
// The big box on /courses for their own slides and whatever else they want to learn from (docs/design/courses.md). Empty, all of
// it takes a drop, a paste or a click. With files chosen or text pasted, it asks for a name and makes the course. What it does is in components/course/useImport.ts. Yellow
// is the student and what they bring (docs/UI.md); it lights up while files are held over it.
import type { CSSProperties } from "react";
import { ACCEPT } from "@/components/course/picked";
import { useImport } from "@/components/course/useImport";
import { copy } from "@/lib/copy";
import { TEXT_LIMITS } from "@/lib/roadmap/source";
import { grad, Look, type Kind } from "./Look";

const words = copy.courses, say = copy.importer;
const him = "var(--color-companion)", answer = "var(--color-answer)", slide = "var(--color-slide)", paper = "var(--color-paper-raised)";

/** Shapes at rest on the box's floor, in units of --u, from each side inwards. `on`: the one that sits on top of it. */
interface Rest { kind: Kind; fill: string; w: number; h?: number; on?: Omit<Rest, "on"> }
const LEFT: Rest[] = [
  { kind: "square", fill: answer, w: 1.15, on: { kind: "ring", fill: him, w: 0.95 } },
  { kind: "dome", fill: him, w: 2, h: 1 },
  { kind: "circle", fill: slide, w: 0.7 },
];
const RIGHT: Rest[] = [
  { kind: "stand", fill: grad(him, answer), w: 0.8, h: 1.9 },
  { kind: "pill", fill: grad(answer, slide), w: 2.1, h: 0.85, on: { kind: "circle", fill: him, w: 0.8 } },
  { kind: "clover", fill: paper, w: 0.75 },
];

function Shape({ s, i }: { s: Omit<Rest, "on">; i: number }) {
  return (
    <span className="c-shape" data-kind={s.kind} style={{ "--w": s.w, "--h": s.h ?? s.w, "--i": i } as CSSProperties}>
      <Look p={s} />
    </span>
  );
}
const Side = ({ set, from }: { set: Rest[]; from: number }) => (
  <span className="c-side">
    {set.map((s, i) => <span key={i} className="c-stack">{s.on && <Shape s={s.on} i={from + i + 3} />}<Shape s={s} i={from + i} /></span>)}
  </span>
);

export function ImportBox({ id }: { id?: string }) {
  const { input, files, left, aside, name, setName, pasting, text, setText, state, error, over, written, sending, length, link, give, create, choose, textFits, startPasting, stopPasting } = useImport();
  const empty = !pasting && files.length === 0;
  /** `behind`: a button opens it, so the keyboard stops at that and not here. */
  const picker = (behind: boolean) => (
    <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" disabled={sending} {...(behind && { tabIndex: -1, "aria-hidden": true })}
      onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; void choose(list); }} />
  );
  const nameField = (
    <input value={name} onChange={(e) => setName(e.target.value)} required={!written} maxLength={120} autoComplete="off"
      aria-label={say.name} placeholder={written ? words.nameLater : say.name} className="c-field" />
  );
  const submit = (ready: boolean) => (
    <button type="submit" disabled={sending || !ready} className="c-go c-go-big">{sending ? (written ? say.reading : say.sending) : say.create}</button>
  );

  return (
    <section id={id} data-tour="import" aria-labelledby="import-h" className="c-box" data-over={over || undefined} {...give}>
      <span aria-hidden className="c-floor"><Side set={LEFT} from={0} /><Side set={RIGHT} from={1} /></span>
      <div className="c-in">
        {empty ? (
          <>
            <label className="c-drop">
              <h1 id="import-h" className="c-title">{over ? say.dropNow : words.heading}</h1>
              <span className="c-body">{words.body}</span>
              <span className="c-go c-go-big">{words.choose}</span>
              {picker(false)}
            </label>
            <button type="button" onClick={startPasting} className="c-quiet">{say.paste}</button>
          </>
        ) : pasting ? (
          <form onSubmit={create} className="c-form">
            <h1 id="import-h" className="c-title">{words.paste}</h1>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} autoFocus aria-label={say.pasteLabel} placeholder={say.pasteHint} className="c-field c-text" />
            {/* Not cut at the limit while pasting: they'd lose the end without seeing it. */}
            <p className="c-count">{link ? say.isLink : length > TEXT_LIMITS.max ? copy.documents.tooLong(TEXT_LIMITS.max) : say.count(length, TEXT_LIMITS.max)}</p>
            <div className="c-row">{nameField}{submit(textFits)}</div>
            <button type="button" disabled={sending} onClick={stopPasting} className="c-quiet">{say.files}</button>
          </form>
        ) : (
          <form onSubmit={create} className="c-form">
            <h1 id="import-h" className="c-title">{words.name}</h1>
            <ul className="c-files">{files.map((f, i) => <li key={i}>{f.name}</li>)}</ul>
            <div className="c-row">{nameField}{submit(written || !!name.trim())}</div>
            <button type="button" disabled={sending} onClick={() => input.current?.click()} className="c-quiet">{say.other}</button>
            {picker(true)}
          </form>
        )}
        <div role="alert" className="c-alert">
          {state === "none" && <p>{say.noneLeft}</p>}
          {state !== "none" && !pasting && left.length > 0 && <p>{say.skipped(left.join(", "))}</p>}
          {!pasting && aside.length > 0 && <p>{say.alone(aside.join(", "))}</p>}
          {state === "failed" && <p>{error ?? copy.home.uploadFailed}</p>}
        </div>
      </div>
    </section>
  );
}
