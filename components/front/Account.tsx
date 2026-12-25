"use client";
// Top right on the course pages: log in or sign up, or, once they have, who they are. It opens a card over the page. The card's
// flow is our site kit's sign-in card (/home/ran/site-kit): the email first, then the password opens under it, Google below,
// and one line to switch between the two. It's drawn in the front page's shapes, and uses the same routes and the same person
// as the older pages' avatar (components/site/Avatar.tsx).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { WORDS } from "@/app/privacy/words";
import { Mascot } from "@/components/guide/Mascot";
import * as api from "@/components/site/api";
import { Face, googleStart, GoogleMark, useGoogleFailed, useMe } from "@/components/site/Avatar";
import type { Me } from "@/lib/account/types";
import { copy } from "@/lib/copy";

const words = copy.account, w = copy.account.card;

export function Account({ me: first }: { me: Me | null }) {
  const router = useRouter();
  // Known from the page itself, so the button never changes its words a moment after it shows.
  const [now, setMe] = useMe(), me = now ?? first;
  const [failed, seen] = useGoogleFailed();
  const dialog = useRef<HTMLDialogElement>(null);
  /** Counts how often it was opened, so it starts afresh each time. */
  const [opened, setOpened] = useState(0);
  const open = () => { setOpened((n) => n + 1); dialog.current?.showModal(); };
  useEffect(() => { if (failed && !dialog.current?.open) dialog.current?.showModal(); }, [failed]);
  // The page shows their own courses, so it's read again when the person changes.
  const changed = (next: Me) => { setMe(next); dialog.current?.close(); router.refresh(); };
  const known = me && !me.guest ? me : null;
  return (
    <>
      <button type="button" onClick={open} aria-haspopup="dialog" aria-label={known ? words.signedIn(known.name ?? known.email ?? "") : w.open} className="c-pill c-account" data-known={!!known || undefined}>
        {known ? <Face me={known} size={40} /> : <span aria-hidden className="c-dot"><svg viewBox="0 0 20 20" width="20" height="20"><circle cx="10" cy="6.6" r="3.6" fill="currentColor" /><path d="M2.8 18a7.2 7.2 0 0 1 14.4 0z" fill="currentColor" /></svg></span>}
        <span className="c-pill-word">{known ? known.name ?? known.email : w.open}</span>
      </button>
      <dialog ref={dialog} aria-labelledby="account-h" className="f-dialog a-dialog" onClose={seen} onClick={(e) => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
        <div className="a-card">
          <button type="button" aria-label={copy.front.close} onClick={() => dialog.current?.close()} className="a-close">
            <svg aria-hidden viewBox="0 0 16 16" width="16" height="16"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
          </button>
          {known ? <SignedIn me={known} onChange={changed} /> : <Form key={`${opened} ${failed}`} failed={failed ? words.googleFailed : null} onDone={changed} />}
        </div>
      </dialog>
    </>
  );
}

function SignedIn({ me, onChange }: { me: Me; onChange: (me: Me) => void }) {
  const out = async () => {
    await api.signOut();
    const r = await api.getMe();
    if (r.ok) onChange(r.body);
  };
  return (
    <>
      <Face me={me} size={72} />
      <h2 id="account-h" className="a-title">{me.name ?? words.guest}</h2>
      {me.email && <p className="a-line">{me.email}</p>}
      <button type="button" onClick={out} className="c-go c-go-big mt-6">{w.logOut}</button>
      <Link href="/privacy" className="c-quiet">{WORDS.link}</Link>
    </>
  );
}

function Form({ failed, onDone }: { failed: string | null; onDone: (me: Me) => void }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [rest, setRest] = useState(false);
  const [state, setState] = useState<"idle" | "working">("idle");
  const [why, setWhy] = useState(failed);
  const next = useRef<HTMLInputElement>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setWhy(null);
    if (!rest) { setRest(true); requestAnimationFrame(() => next.current?.focus()); return; }
    const f = new FormData(e.currentTarget), get = (k: string) => String(f.get(k) ?? "");
    setState("working");
    const r = await (mode === "up" ? api.signUp(get("name").trim(), get("email").trim(), get("password")) : api.signIn(get("email").trim(), get("password")))
      .catch(() => ({ ok: false as const, error: words.failed }));
    setState("idle");
    if (r.ok) onDone(r.body); else setWhy(r.error); // the route says why, in words for them
  };
  const label = mode === "up" ? words.signUp : w.logIn;
  return (
    <>
      <Mascot face="pleased" size={56} />
      <h2 id="account-h" className="a-title">{label}</h2>
      <p className="a-line">{w.why}</p>
      <form onSubmit={submit} className="a-form">
        <input name="email" type="email" required autoFocus autoComplete="email" aria-label={words.email} placeholder={words.email} className="a-field" />
        {/* Opens under the email; until then it's switched off, so it's neither asked for nor reached with Tab. */}
        <div className="a-rest" data-open={rest || undefined}>
          <div>
            {mode === "up" && <input ref={next} name="name" required maxLength={60} disabled={!rest} autoComplete="name" aria-label={words.name} placeholder={words.name} className="a-field" />}
            <input ref={mode === "up" ? undefined : next} name="password" type="password" required minLength={mode === "up" ? 8 : 1} disabled={!rest} autoComplete={mode === "up" ? "new-password" : "current-password"} aria-label={words.password} placeholder={words.password} className="a-field" />
          </div>
        </div>
        {why && <p role="alert" className="a-why">{why}</p>}
        <button type="submit" disabled={state === "working"} className="c-go c-go-big w-full">{state === "working" ? words.working : rest ? label : w.next}</button>
      </form>
      {/* A link, so the whole page goes to Google and comes back here; its address is made when it's pressed. */}
      <a href="/api/account/google" onClick={(e) => { e.currentTarget.href = googleStart(); }} className="a-google"><GoogleMark />{words.google}</a>
      <p className="a-line mt-5">
        {mode === "in" ? w.noAccount : w.haveAccount}{" "}
        <button type="button" onClick={() => { setMode(mode === "in" ? "up" : "in"); setWhy(null); }} className="a-switch">{mode === "in" ? words.signUp : w.logIn}</button>
      </p>
      <Link href="/privacy" className="c-quiet">{WORDS.link}</Link>
    </>
  );
}
