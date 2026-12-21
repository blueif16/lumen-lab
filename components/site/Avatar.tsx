"use client";
// The person, in the top right corner: a colour with their initial (preset pictures come later), and a panel to sign in,
// sign up, choose a colour or sign out. Everyone is someone: a guest until they sign up (lib/account/types.ts).
import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Me } from "@/lib/account/types";
import { copy } from "@/lib/copy";
import * as api from "./api";
import { Star } from "./Marks";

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

export function Face({ me, size = 40 }: { me: Me | null; size?: number }) {
  const initial = me?.name?.trim().charAt(0).toUpperCase() ?? "";
  return (
    <span aria-hidden className="grid place-items-center rounded-full font-display font-medium text-navy transition-colors duration-500"
      style={{ width: size, height: size, background: me?.avatar.color ?? "var(--color-paper-deep)", fontSize: size * 0.5, boxShadow: "inset 0 -2px 0 rgb(0 0 0 / 0.18)" }}>
      {initial || <Star size={size * 0.38} className="text-navy/70" />}
    </span>
  );
}

export function Avatar() {
  const [me, setMe] = useMe();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={me?.name ? words.signedIn(me.name) : words.open} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}
        className="group relative grid cursor-pointer place-items-center rounded-full p-[3px]">
        <span aria-hidden className={cx("absolute inset-0 rounded-full border-[1.5px] border-byrne-blue transition-[transform,opacity] duration-500", open ? "scale-100 opacity-100" : "scale-75 opacity-0 group-hover:scale-100 group-hover:opacity-100")} />
        <Face me={me} />
      </button>
      {open && me && <Panel id={panelId} me={me} onChange={setMe} />}
    </div>
  );
}

function Panel({ id, me, onChange }: { id: string; me: Me; onChange: (me: Me) => void }) {
  const [mode, setMode] = useState<"up" | "in">("up");
  const [state, setState] = useState<"idle" | "working" | "failed">("idle");
  const [why, setWhy] = useState<string | null>(null);
  const field = "mt-1.5 h-11 w-full rounded-lg border border-navy/20 bg-paper px-3 text-[15px] text-navy outline-none placeholder:text-navy-soft/70 focus:border-byrne-blue";
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    setState("working");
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
    </div>
  );
}
