"use client";
// The person, in the top right corner: a colour with their initial (preset pictures come later), and a panel to sign in,
// sign up, choose a colour or sign out. Everyone is someone: a guest until they sign up (lib/account/types.ts).
import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import type { Me } from "@/lib/account/types";
import { copy } from "@/lib/copy";
import * as api from "./api";
import { THEIRS } from "./theirs";

const words = copy.account;
/** The colours offered, each light enough for a navy initial. Outside colours: they never mean anything in the lesson. */
export const AVATAR_COLORS = ["#f0b42a", "#e5533a", "#8fc1a9", "#7fa3e0", "#d98aa6", "#d6d3c7"];
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

let shared: Me | null = null;
const listeners = new Set<(me: Me) => void>();
const publish = (me: Me) => { shared = me; for (const f of listeners) f(me); };

/** The person, shared by every component that shows them. */
export function useMe(): [Me | null, (me: Me) => void] {
  const [me, setMe] = useState<Me | null>(shared);
  useEffect(() => {
    listeners.add(setMe);
    if (!shared) api.getMe().then((r) => r.ok && publish(r.body), () => {});
    return () => { listeners.delete(setMe); };
  }, []);
  return [me, publish];
}

/** Somebody without a name yet. */
export const Somebody = ({ size = 20 }: { size?: number }) => (
  <svg aria-hidden viewBox="0 0 20 20" width={size} height={size}><circle cx="10" cy="6.6" r="3.6" fill="currentColor" /><path d="M2.8 18a7.2 7.2 0 0 1 14.4 0z" fill="currentColor" /></svg>
);

export function Face({ me, size = 40 }: { me: Me | null; size?: number }) {
  const initial = me?.name?.trim().charAt(0).toUpperCase() ?? "";
  // Their Google picture, if they have one; the colour and initial when it doesn't load.
  const [broken, setBroken] = useState<string | null>(null);
  const picture = me?.avatar.picture && me.avatar.picture !== broken ? me.avatar.picture : null;
  return (
    <span aria-hidden className="grid place-items-center overflow-hidden rounded-full font-display font-medium text-navy transition-colors duration-500"
      style={{ width: size, height: size, background: me?.avatar.color ?? "var(--color-paper-deep)", fontSize: size * 0.5, boxShadow: "inset 0 -2px 0 rgb(0 0 0 / 0.18)" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Google's own address, any size; nothing for next/image to do */}
      {picture ? <img src={picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(picture)} className="size-full object-cover" />
        : initial || <Somebody size={size / 2} />}
    </span>
  );
}

/** Google's mark, as Google gives it for sign-in buttons. */
export function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-[18px]">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
  );
}

/** Where Google sign-in starts, coming back to this page. */
export const googleStart = () => `/api/account/google?back=${encodeURIComponent(location.pathname + location.search)}`;

// Back from Google without signing in (app/api/account/google/callback adds ?signin=failed): the panel opens and says so,
// once. Read in the browser before the first render; taken out of the address after it.
let googleFailed = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("signin") === "failed";
const failedWatchers = new Set<() => void>();
const watchFailed = (f: () => void) => { failedWatchers.add(f); return () => { failedWatchers.delete(f); }; };
const failedSeen = () => { googleFailed = false; for (const f of failedWatchers) f(); };

/** Whether they've just come back from Google without signing in, and what to call once they've been told. */
export function useGoogleFailed(): [boolean, () => void] {
  const failed = useSyncExternalStore(watchFailed, () => googleFailed, () => false);
  useEffect(() => {
    if (!failed) return;
    const url = new URL(location.href);
    url.searchParams.delete("signin");
    history.replaceState(history.state, "", url);
  }, [failed]);
  return [failed, failedSeen];
}

export function Avatar() {
  const [me, setMe] = useMe();
  const [failed] = useGoogleFailed();
  const [chosen, setOpen] = useState(false);
  const open = chosen || failed;
  const close = () => { setOpen(false); if (googleFailed) failedSeen(); };
  const box = useRef<HTMLDivElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={me?.name ? words.signedIn(me.name) : words.open} aria-expanded={open} aria-controls={panelId} onClick={() => (open ? close() : setOpen(true))}
        className="group relative grid cursor-pointer place-items-center rounded-full p-[3px]">
        <span aria-hidden className={cx("absolute inset-0 rounded-full border-[1.5px] border-byrne-blue transition-[transform,opacity] duration-500", open ? "scale-100 opacity-100" : "scale-75 opacity-0 group-hover:scale-100 group-hover:opacity-100")} />
        <Face me={me} />
      </button>
      {open && me && <Panel id={panelId} me={me} onChange={setMe} failed={failed ? words.googleFailed : null} />}
    </div>
  );
}

function Panel({ id, me, onChange, failed }: { id: string; me: Me; onChange: (me: Me) => void; failed: string | null }) {
  const [mode, setMode] = useState<"up" | "in">("up");
  const [state, setState] = useState<"idle" | "working" | "failed">("idle");
  const [why, setWhy] = useState<string | null>(null);
  const [googleWhy, setGoogleWhy] = useState(failed);
  const field = "mt-1.5 h-11 w-full rounded-lg border border-navy/20 bg-paper px-3 text-[15px] text-navy outline-none placeholder:text-navy-soft/70 focus:border-byrne-blue";
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    setState("working");
    setGoogleWhy(null);
    const r = mode === "up" ? await api.signUp(get("name"), get("email"), get("password")) : await api.signIn(get("email"), get("password"));
    if (r.ok) { onChange(r.body); setState("idle"); } else { setWhy(r.error); setState("failed"); } // the route says why, in words for them
  };
  const color = async (c: string) => {
    onChange({ ...me, avatar: { ...me.avatar, color: c } });
    const r = await api.updateMe({ avatar: { ...me.avatar, color: c } });
    if (r.ok) onChange(r.body);
  };
  const out = async () => {
    await api.signOut();
    const r = await api.getMe();
    if (r.ok) onChange(r.body);
  };
  return (
    <div id={id} role="dialog" aria-label={words.open}
      className="out-rise absolute top-[calc(100%+12px)] right-0 z-50 w-[min(22rem,calc(100vw-2.5rem))] rounded-2xl border border-navy/15 bg-paper-raised p-5 text-navy shadow-[0_30px_80px_rgb(21_24_58/0.2)]"
      style={{ animationDuration: "420ms" }}>
      <div className="flex items-center gap-3.5">
        <Face me={me} size={48} />
        <div className="min-w-0">
          <p className="truncate font-display text-[22px] leading-tight">{me.name ?? words.guest}</p>
          {me.email && <p className="truncate text-[14px] text-navy-soft">{me.email}</p>}
        </div>
      </div>
      {/* On a phone the corner has room for the avatar only, so the pages are reached from here. */}
      <nav aria-label={copy.site.nav.label} className="mt-5 flex flex-col gap-1 border-b border-navy/10 pb-4 sm:hidden">
        {([["/search", copy.site.nav.search], ["/courses", copy.site.nav.library], ["/explore", copy.site.nav.explore], ["/about", copy.site.nav.about]] as const).map(([href, label]) => (
          <Link key={href} href={href} className="py-1.5 font-display text-[21px] leading-tight text-navy hover:text-byrne-blue">{label}</Link>
        ))}
      </nav>
      <fieldset className="mt-5">
        <legend className="text-[14px] text-navy-soft">{words.color}</legend>
        <div className="mt-2 flex gap-2.5">
          {AVATAR_COLORS.map((c, i) => (
            <button key={c} type="button" aria-label={words.colorName(i + 1)} aria-pressed={me.avatar.color === c} onClick={() => color(c)}
              className={cx("size-8 cursor-pointer rounded-full transition-transform duration-300 hover:scale-110", me.avatar.color === c && "ring-2 ring-navy ring-offset-2 ring-offset-paper-raised")}
              style={{ background: c }} />
          ))}
        </div>
      </fieldset>
      {me.guest ? (
        <form onSubmit={submit} className="mt-6 border-t border-navy/10 pt-5">
          <p className="font-display text-[19px] leading-snug">{words.guestTitle}</p>
          <p className="mt-1.5 text-[14px] leading-relaxed text-navy-soft">{words.guestBody}</p>
          {/* A link, so the whole page goes to Google and comes back here; its address is made when it's pressed. */}
          <a href="/api/account/google" onClick={(e) => { e.currentTarget.href = googleStart(); }}
            className="mt-4 flex h-11 w-full items-center justify-center gap-2.5 rounded-full border border-navy/20 bg-paper text-[15px] font-semibold text-navy transition-colors duration-300 hover:border-byrne-blue">
            <GoogleMark />{words.google}
          </a>
          {googleWhy && <p role="alert" className="mt-2 text-[14px] text-byrne-red-ink">{googleWhy}</p>}
          <p className="mt-4 flex items-center gap-3 text-[13px] text-navy-soft before:h-px before:flex-1 before:bg-navy/10 after:h-px after:flex-1 after:bg-navy/10">{words.or}</p>
          {mode === "up" && <label className="mt-4 block text-[14px] text-navy-soft">{words.name}<input name="name" required autoComplete="name" className={field} /></label>}
          <label className="mt-3 block text-[14px] text-navy-soft">{words.email}<input name="email" type="email" required autoComplete="email" className={field} /></label>
          <label className="mt-3 block text-[14px] text-navy-soft">{words.password}<input name="password" type="password" required minLength={mode === "up" ? 8 : 1} autoComplete={mode === "up" ? "new-password" : "current-password"} className={field} /></label>
          {state === "failed" && <p role="alert" className="mt-3 text-[14px] text-byrne-red-ink">{why ?? words.failed}</p>}
          <div className="mt-5 flex items-center justify-between gap-3">
            <button type="button" onClick={() => setMode(mode === "up" ? "in" : "up")} className="corner-link cursor-pointer text-[14px]">{mode === "up" ? words.haveAccount : words.newHere}</button>
            <button type="submit" disabled={state === "working"} className="leaf h-11 cursor-pointer rounded-full px-6 text-[15px] font-semibold text-navy disabled:opacity-60">
              {state === "working" ? words.working : mode === "up" ? words.signUp : words.signIn}
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-6 flex justify-end border-t border-navy/10 pt-4">
          <button type="button" onClick={out} className="corner-link cursor-pointer text-[15px]">{words.signOut}</button>
        </div>
      )}
      <p className="mt-4 flex flex-wrap justify-between gap-x-3 border-t border-navy/10 pt-3 text-[14px]">
        {THEIRS.map(({ href, label }) => <Link key={href} href={href} className="corner-link">{label}</Link>)}
      </p>
    </div>
  );
}
