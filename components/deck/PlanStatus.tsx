"use client";
import { words } from "@/components/guide/words";
import { copy } from "@/lib/copy";
import { needsRouter } from "@/lib/interactions";
import { outputKinds, type Exchange, type SlideCard } from "@/lib/client/session-store";
import { OutputIcon, TONE } from "./OutputIcon";
import { cx } from "./ui";

export const isWorking = (x: Exchange) => !!x.run && x.run.phase !== "done" && x.run.phase !== "failed";

/** The one line about what's being done, from the moment the question is sent, with what it will give back. */
export function StatusLine({ x }: { x: Exchange }) {
  const kinds = outputKinds(x);
  return (
    <p role="status" className="flex min-h-9 items-center gap-2.5 text-sm text-ink-dim">
      <span className="flex shrink-0 motion-safe:animate-pulse items-center gap-2 text-ink-dim">
        {kinds.length ? kinds.map((k) => <OutputIcon key={k} kind={k} className={TONE[k].text} />) : <span aria-hidden className="size-2 rounded-full bg-current" />}
      </span>
      {x.run?.statusLine || (
        // A chip alone has nothing to read: the server starts at once and says so. These words only come up if it's slow.
        <span className={needsRouter(x.ask) ? undefined : "if-slow"}>{words.doing[x.cards.length ? "making" : x.shown || x.answer ? "answering" : "thinking"]}</span>
      )}
    </p>
  );
}

/** A slide that's being made, or that is there. It opens once it can be read. */
export function SlideRow({ card: c, open, onOpen }: { card: Omit<SlideCard, "key">; open?: string; onOpen: (nodeId: string) => void }) {
  return (
    <button type="button" data-slide-card={c.status} disabled={!c.nodeId} onClick={() => c.nodeId && onOpen(c.nodeId)}
      className={cx("flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left text-sm disabled:cursor-default",
        c.status === "ready" ? "bg-slide/20 hover:bg-slide/45" : c.status === "failed" ? "bg-failed/20 hover:bg-failed/35" : "bg-soft enabled:hover:bg-line")}>
      <OutputIcon kind="slide" state={c.status} size={26} className={c.status === "failed" ? "text-failed-ink" : "text-slide-ink"} />
      <span className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">
        {c.label && c.status !== "ready" && <span className="mr-2 text-[13px] text-slide-ink">{c.label}</span>}
        {c.title}
      </span>
      {c.status === "ready" && c.label && <span className="shrink-0 font-semibold text-slide-ink">{open ?? copy.marker.openSlide(c.label)}</span>}
      {c.status !== "ready" && (
        <span className={cx("shrink-0 text-[13px]", c.status === "failed" ? "text-failed-ink" : "text-ink-dim")}>
          {c.status === "failed" ? copy.tree.failed : copy.tree.pending}
        </span>
      )}
    </button>
  );
}

/** One row per planned slide. It's there with its title before the slide exists. */
export function SlideCards({ x, onOpen, className }: { x: Exchange; onOpen: (nodeId: string) => void; className?: string }) {
  if (!x.cards.length) return null;
  return <ul className={cx("space-y-1.5", className)}>{x.cards.map((c) => <li key={c.key}><SlideRow card={c} onOpen={onOpen} /></li>)}</ul>;
}
