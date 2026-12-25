"use client";
// Bringing slides, or something to read that slides are written from, in the look of the About page's drawn board or of the older paper pages. What it does is in useImport.ts;
// /courses has its own box (components/front/ImportBox.tsx).
import { useId } from "react";
import { copy } from "@/lib/copy";
import { TEXT_LIMITS } from "@/lib/roadmap/source";
import { BoardButton } from "./ui";
import { ACCEPT } from "./picked";
import { useImport } from "./useImport";

/** paper: on the outside pages (Construction's colourway). board: in the About page's drawn board look. */
export function NewCourse({ id, tone = "paper" }: { id?: string; tone?: "paper" | "board" }) {
  const paper = tone === "paper";
  const nameId = useId();
  const { input, files, left, aside, name, setName, pasting, text, setText, state, error, over, written, sending, length, link, give, create, choose, textFits, startPasting, stopPasting } = useImport();
  /** `behind`: a button opens it, so the keyboard stops at that and not here. */
  const picker = (behind: boolean) => (
    <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" disabled={sending} {...(behind && { tabIndex: -1, "aria-hidden": true })}
      onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; void choose(list); }} />
  );
  const field = paper ? "mt-1.5 h-11 w-full rounded-lg border border-navy/20 bg-paper px-4 text-base text-navy outline-none focus:border-byrne-blue" : "mt-1.5 h-11 w-full rounded-md border-[1.5px] border-ink/25 bg-card px-4 text-base text-ink focus:border-ink";
  const quiet = `cursor-pointer text-[15px] underline-offset-4 hover:underline ${paper ? "text-navy/65 hover:text-byrne-blue" : "text-ink-dim hover:text-ink"}`;
  const submit = (disabled: boolean) => {
    const label = sending ? (written ? copy.importer.reading : copy.importer.sending) : copy.importer.create;
    return paper
      ? <button type="submit" disabled={sending || disabled} className="leaf h-11 cursor-pointer rounded-full px-6 text-[15px] font-semibold text-navy disabled:cursor-default disabled:opacity-50">{label}</button>
      : <BoardButton type="submit" disabled={sending || disabled}>{label}</BoardButton>;
  };

  return (
    <section id={id} data-tour="import" aria-labelledby={`${nameId}-h`} {...give} className={paper ? "scroll-mt-24 rounded-[18px] border border-navy/15 bg-paper-raised/70 p-5 text-navy sm:p-7" : "scroll-mt-24 rounded-[14px] border-2 border-ink bg-card p-5 sm:p-6"}>
      <h2 id={`${nameId}-h`} className={paper ? "font-display text-[28px] leading-tight" : "text-xl font-semibold"}>{copy.importer.heading}</h2>
      {pasting ? (
        <form onSubmit={create} className="mt-4">
          <label className="block">
            <span className="text-[15px] font-medium">{copy.importer.pasteLabel}</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} autoFocus placeholder={copy.importer.pasteHint}
              className={paper ? "mt-1.5 block min-h-44 w-full resize-y rounded-xl border border-navy/20 bg-paper px-4 py-3 text-base leading-relaxed text-navy outline-none focus:border-byrne-blue" : "mt-1.5 block min-h-44 w-full resize-y rounded-md border-[1.5px] border-ink/25 bg-card px-4 py-3 text-base leading-relaxed text-ink focus:border-ink"} />
          </label>
          {/* Not cut at the limit while pasting: they'd lose the end without seeing it. */}
          <p className={`mt-1 text-right text-[13px] tabular-nums ${!link && length > TEXT_LIMITS.max ? (paper ? "text-byrne-red-ink" : "font-semibold") : paper ? "text-navy/55" : "text-ink-dim"}`}>
            {link ? copy.importer.isLink : length > TEXT_LIMITS.max ? copy.documents.tooLong(TEXT_LIMITS.max) : copy.importer.count(length, TEXT_LIMITS.max)}
          </p>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <label className="min-w-60 flex-1">
              <span className="text-[15px] font-medium">{copy.importer.name}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" placeholder={copy.importer.nameLater} className={field} />
            </label>
            {submit(!textFits)}
          </div>
          <button type="button" disabled={sending} onClick={stopPasting} className={`mt-3 ${quiet}`}>{copy.importer.files}</button>
        </form>
      ) : files.length === 0 ? (
        <>
          <label className={paper
            ? `mt-5 flex min-h-44 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed px-6 py-8 text-center transition-colors duration-300 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-byrne-blue ${over ? "border-byrne-blue bg-byrne-yellow/15" : "border-navy/25 hover:border-byrne-blue/70"}`
            : `mt-4 flex min-h-44 cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-6 py-8 text-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${over ? "border-ink bg-you/30" : "hatch border-ink/35 hover:border-ink"}`}>
            <FileIcons paper={paper} />
            <span className={`mt-2 max-w-md text-balance ${paper ? "font-display text-[21px]" : "text-lg font-semibold"}`}>{over ? copy.importer.dropNow : copy.importer.choose}</span>
            <span className={`max-w-md text-[15px] ${paper ? "text-navy/65" : "text-ink-dim"}`}>{copy.importer.hint}</span>
            {picker(false)}
          </label>
          <button type="button" onClick={startPasting} className={`mt-3 ${quiet}`}>{copy.importer.paste}</button>
        </>
      ) : (
        <form onSubmit={create} className="mt-4">
          <ul className="flex flex-wrap gap-2">
            {files.map((f, i) => (
              <li key={i} className={`flex max-w-full items-center gap-2 rounded-md py-1.5 pr-3 pl-2 text-[15px] ${paper ? "border border-navy/15 bg-paper" : "border-[1.5px] border-ink/20 bg-soft"}`}>
                <span aria-hidden className={`rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase ${paper ? "bg-byrne-yellow text-navy" : "bg-ink text-card"}`}>{f.name.split(".").pop()}</span>
                <span className="truncate">{f.name}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="min-w-60 flex-1">
              <span className="text-[15px] font-medium">{copy.importer.name}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} required={!written} maxLength={120} autoComplete="off" placeholder={written ? copy.importer.nameLater : undefined} className={field} />
            </label>
            {submit(!written && !name.trim())}
          </div>
          <button type="button" disabled={sending} onClick={() => input.current?.click()} className={`mt-3 ${quiet}`}>
            {copy.importer.other}
          </button>
          {picker(true)}
        </form>
      )}
      <div role="alert" className={`mt-3 space-y-1 text-[15px] empty:hidden ${paper ? "text-byrne-red-ink" : ""}`}>
        {state === "none" && <p>{copy.importer.noneLeft}</p>}
        {state !== "none" && !pasting && left.length > 0 && <p className="[overflow-wrap:anywhere]">{copy.importer.skipped(left.join(", "))}</p>}
        {!pasting && aside.length > 0 && <p className="[overflow-wrap:anywhere]">{copy.importer.alone(aside.join(", "))}</p>}
        {state === "failed" && <p>{error ?? copy.home.uploadFailed}</p>}
      </div>
    </section>
  );
}

/** A file shape for each kind of file it takes. */
function FileIcons({ paper }: { paper: boolean }) {
  const file = (label: string, tilt: string) => (
    <span className={`relative grid h-16 w-13 place-items-end rounded-[6px] p-1.5 ${paper ? "bg-paper-raised text-navy shadow-[0_10px_24px_rgb(21_24_58/0.16)]" : "border-2 border-ink bg-card"} ${tilt}`}>
      <span className="absolute top-2.5 left-2 h-1 w-6 rounded-full bg-ink/20" />
      <span className="absolute top-5 left-2 h-1 w-4 rounded-full bg-ink/20" />
      <span className={`rounded px-1 py-px text-[10px] font-semibold ${paper ? "bg-byrne-yellow text-navy" : "bg-ink text-card"}`}>{label}</span>
    </span>
  );
  return <span aria-hidden className="flex items-end gap-1">{file("PPTX", "-rotate-6")}{file("PDF", "rotate-3")}{file("DOCX", "-rotate-2")}</span>;
}
