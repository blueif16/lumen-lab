"use client";
// The name at the top of a course's page. Beside it, for the person who made the course, the one small menu to give it another
// name or to delete it. The name is changed where it stands; deleting asks once and says what goes (docs/design/courses.md).
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { WORDS } from "@/app/privacy/words";
import { Mascot } from "@/components/guide/Mascot";
import { BACK } from "@/components/site/PageSlide";
import { copy } from "@/lib/copy";
import { api, fitted, Refused, whyNot } from "./ui";
import { words as own } from "./words";

const words = own.own;

/** `mine`: they made it. `onNamed`: the page has the new name at once, and the old one again when it couldn't be saved. */
export function CourseName({ id, title, lang, mine, onNamed }: { id: string; title: string; lang?: string; mine: boolean; onNamed: (title: string) => void }) {
  const router = useRouter();
  /** What stands in the field while they write. null: it's only the name. */
  const [typed, setTyped] = useState<string | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const ask = useRef<HTMLDialogElement>(null);

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    const name = typed?.replace(/\s+/g, " ").trim();
    if (typed === null) return;
    setTyped(null);
    setWhy(null);
    if (!name || name === title) return;
    onNamed(name);
    try {
      await api(`/api/courses/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: name }) });
      router.refresh(); // the browser's tab has the name too
    } catch (e) {
      onNamed(title);
      setTyped(name);
      setWhy(whyNot(e, words.renameFailed));
    }
  };

  return (
    <>
      <div className="c-title c-fit c-named" {...fitted(typed ?? title)} lang={lang}>
        {typed === null ? <h1>{title}</h1> : (
          <form onSubmit={save} className="contents">
            <textarea value={typed} onChange={(e) => { setTyped(e.target.value); setWhy(null); }} onFocus={(e) => e.target.select()} autoFocus rows={1} maxLength={120} aria-label={copy.importer.name} enterKeyHint="done"
              onBlur={() => save()} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void save(e); if (e.key === "Escape") { setTyped(null); setWhy(null); } }} className="c-rename" />
          </form>
        )}
        {mine && <More hidden={typed !== null} onRename={() => { setWhy(null); setTyped(title); }} onDelete={() => ask.current?.showModal()} />}
      </div>
      {why && <p role="alert" className="c-note mt-2">{why}</p>}
      {mine && <Delete id={id} dialog={ask} />}
    </>
  );
}

/** It keeps its place while the name is being written, so that the name doesn't jump. */
function More({ hidden, onRename, onDelete }: { hidden: boolean; onRename: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("focusin", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const does = (what: () => void) => () => { setOpen(false); what(); };
  return (
    <div ref={box} className="c-more" lang="en" style={hidden ? { visibility: "hidden" } : undefined}>
      <button type="button" aria-label={words.more} aria-expanded={open} onClick={() => setOpen(!open)} className="c-dots">
        <svg aria-hidden viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><circle cx="3.5" cy="10" r="1.9" /><circle cx="10" cy="10" r="1.9" /><circle cx="16.5" cy="10" r="1.9" /></svg>
      </button>
      {open && (
        <div className="c-menu">
          <button type="button" onClick={does(onRename)}>{words.rename}</button>
          <button type="button" onClick={does(onDelete)}>{words.delete}</button>
        </div>
      )}
    </div>
  );
}

function Delete({ id, dialog }: { id: string; dialog: React.RefObject<HTMLDialogElement | null> }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy: boolean; why: string | null }>({ busy: false, why: null });
  const yes = async () => {
    setState({ busy: true, why: null });
    try {
      await api(`/api/courses/${id}`, { method: "DELETE" });
    } catch (e) {
      // Gone already, from another tab.
      if (!(e instanceof Refused && e.status === 404)) return setState({ busy: false, why: whyNot(e, words.deleteFailed) });
    }
    router.replace("/courses", { transitionTypes: BACK });
  };
  return (
    <dialog ref={dialog} aria-labelledby="delete-h" className="f-dialog a-dialog" onClose={() => setState({ busy: false, why: null })} onClick={(e) => { if (e.target === e.currentTarget && !state.busy) dialog.current?.close(); }}>
      <div className="a-card">
        <Mascot face="puzzled" size={56} />
        <h2 id="delete-h" className="a-title">{words.ask}</h2>
        <p className="a-line">{words.takes}</p>
        {state.why && <p role="alert" className="a-why">{state.why}</p>}
        <button type="button" disabled={state.busy} onClick={yes} className="c-go c-go-big mt-6">{WORDS.remove.sure}</button>
        <button type="button" autoFocus disabled={state.busy} onClick={() => dialog.current?.close()} className="c-quiet">{WORDS.remove.keep}</button>
      </div>
    </dialog>
  );
}
