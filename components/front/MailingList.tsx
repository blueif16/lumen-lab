"use client";
// The end of the front page: an email for the day it's out, and for news (app/api/mailing-list). The route says what's wrong
// with an address, in our words, so the browser's own check is off.
import { useState, type FormEvent } from "react";
import * as api from "@/components/site/api";
import { copy } from "@/lib/copy";

const w = copy.front.mail;

export function MailingList() {
  const [state, setState] = useState<"idle" | "sending" | "joined">("idle");
  const [why, setWhy] = useState<string | null>(null);
  const join = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "");
    setState("sending"); setWhy(null);
    const r = await api.joinMailingList(email).catch(() => ({ ok: false as const, error: w.failed }));
    if (r.ok) setState("joined"); else { setState("idle"); setWhy(r.error); }
  };
  return (
    <div className="r-mail">
      {state === "joined" ? <p role="status" className="r-joined">{w.joined}</p> : (
        <form noValidate onSubmit={join} className="r-join" data-help="email" data-hints="end">
          <input name="email" type="email" autoComplete="email" aria-label={w.field} placeholder={w.field} aria-invalid={!!why} aria-describedby="mail-why" />
          <button type="submit" disabled={state === "sending"}>{state === "sending" ? w.joining : w.join}</button>
        </form>
      )}
      <p id="mail-why" role="alert" className="r-why">{why}</p>
    </div>
  );
}
