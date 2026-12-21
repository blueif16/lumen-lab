"use client";
// A picture on the board (docs/design/widgets.md, "Images"). The same props and chrome as WidgetFrame, but no sandboxed frame:
// there is no script in it, only an <img>: a generated picture from our own GET /api/images/:id, a web one straight from its
// address. It says ready when the picture has loaded, failed if it can't, and a web picture shows where it came from as a link.
import { useEffect, useRef, useState } from "react";
import { TYPE_SCALE } from "@/lib/board/sizes";
import type { WidgetFrameProps } from "./WidgetFrame";
import { checkImageData, isMade, type ImageData } from "@/lib/images/schema";

// COPY: the words on a picture.
const words = {
  making: "Making the picture",
  finding: "Finding a picture",
  failed: "This picture didn't come out.",
  save: "Save to my library",
  open: "Open alone",
  generated: "Generated picture",
  source: "Source",
};

/** The page a web picture came from, as its host: "en.wikipedia.org". */
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

const offers = { state: [], actions: [], marks: [] };

/** Drawn like the board's icons: 20 px, a 1.6 px line. save: a bookmark; open: corners pulled outwards. */
const ICONS = {
  save: "M6 3.5h8v13l-4-3-4 3z",
  open: "M3.5 8V3.5H8M12 3.5h4.5V8M16.5 12v4.5H12M8 16.5H3.5V12",
};
const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 20 20" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

/**
 * Its words in screen pixels times its text size, like a frame's type (public/widget-frame/runtime.js): on a board drawn smaller
 * than its own size, --px is one screen pixel in board pixels (components/board/board.css); anywhere else it is a pixel.
 */
const type = (px: number, size: WidgetFrameProps["size"]) => `calc(${px * TYPE_SCALE[size ?? "m"]} * var(--px, 1px))`;

export function ImageWidget({ spec, id, tokens, interactive, size, chrome = true, onEvent, onSave, onFocus }: WidgetFrameProps) {
  const checked = checkImageData(spec.data);
  const data: ImageData | null = checked.ok ? checked.data : null;
  const made = data && isMade(data) ? data : null;
  // What its picture did, by what it shows: a new asset or address starts again from "building".
  const [result, setResult] = useState<{ asset: string; state: "ready" | "failed" } | null>(null);
  // What it shows, as a key: our asset, or a web picture's address.
  const shown = made ? (made.source === "web" ? made.url : made.asset) : null;
  const state = !checked.ok ? "failed" : shown && result?.asset === shown ? result.state : "building";
  const img = useRef<HTMLImageElement>(null);
  const told = useRef<string | null>(null);
  const events = useRef(onEvent);
  useEffect(() => { events.current = onEvent; });

  /** Tells the page once per asset and outcome. */
  const report = (key: string, e: Parameters<WidgetFrameProps["onEvent"]>[0]) => {
    if (told.current === key) return;
    told.current = key;
    events.current(e);
  };
  const loaded = (asset: string, ok: boolean) => {
    setResult({ asset, state: ok ? "ready" : "failed" });
    report(`${asset}:${ok}`, ok ? { type: "ready", offers } : { type: "failed", error: "The picture didn't load." });
  };

  // A wrong spec never shows; he is told why.
  const issues = checked.ok ? null : checked.issues.join("; ");
  useEffect(() => {
    if (issues) report(`issues:${issues}`, { type: "failed", error: issues });
  }, [issues]);

  // A picture already in the browser's cache can finish loading before React is listening.
  useEffect(() => {
    const el = img.current;
    if (shown && el?.complete) loaded(shown, el.naturalWidth > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  const { colors, fonts } = tokens;
  const waiting = !made && state !== "failed";
  const from = made?.source === "web" ? (made.link ?? made.url) : null;

  return (
    <figure data-widget={id} className="m-0 flex h-full w-full min-h-0 flex-col overflow-hidden"
      style={{ background: colors.surface, color: colors.text, fontFamily: fonts.body, border: `1px solid ${colors.border}`, borderRadius: 12 }}
      onPointerDown={interactive ? () => events.current({ type: "touch" }) : undefined}>
      {chrome && (
        <header className="flex shrink-0 items-center gap-1 py-1 pl-3 pr-1.5 text-[15px]" style={{ borderBottom: `1px solid ${colors.border}` }}>
          <span className="min-w-0 flex-1 truncate font-semibold" style={{ fontFamily: fonts.heading }}>{spec.title}</span>
          {state === "ready" && onSave && (
            <button type="button" aria-label={words.save} title={words.save} onClick={onSave}
              className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-black/5" style={{ color: colors.primary }}>
              <Icon d={ICONS.save} />
            </button>
          )}
          {state === "ready" && onFocus && (
            <button type="button" aria-label={words.open} title={words.open} onClick={onFocus}
              className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-black/5" style={{ color: colors.primary }}>
              <Icon d={ICONS.open} />
            </button>
          )}
        </header>
      )}
      <div className="relative min-h-0 flex-1">
        {made && shown && state !== "failed" && (
          // Our own picture from our own route, or a web one from its address: next/image would only add a copy.
          // eslint-disable-next-line @next/next/no-img-element
          <img ref={img} src={made.source === "web" ? made.url : `/api/images/${made.asset}`} alt={made.alt} draggable={false}
            {...(made.source === "generated" ? { width: made.width, height: made.height } : { referrerPolicy: "no-referrer" as const })}
            className="absolute inset-0 h-full w-full object-contain" style={{ opacity: state === "ready" ? 1 : 0, transition: "opacity 200ms" }}
            onLoad={() => loaded(shown, true)} onError={() => loaded(shown, false)} />
        )}
        {(waiting || (made && state === "building")) && (
          <div role="status" className="absolute inset-0 flex items-center justify-center text-[15px]" style={{ color: colors.muted }}>
            {data?.source === "web" ? words.finding : words.making}
          </div>
        )}
        {state === "failed" && (
          <div role="status" className="absolute inset-0 flex items-center justify-center px-4 text-center text-[15px]" style={{ color: colors.muted }}>
            {words.failed}
          </div>
        )}
      </div>
      {made && state !== "failed" && (made.caption || from || made.source === "generated") && (
        <figcaption className="shrink-0 px-3 py-1.5 leading-snug" style={{ color: colors.muted, borderTop: `1px solid ${colors.border}`, fontSize: type(13, size) }}>
          {made.caption && <span className="block" style={{ color: colors.text, fontSize: type(15, size) }}>{made.caption}</span>}
          {from && (
            <span className="block truncate">
              {words.source}{": "}
              <a href={from} target="_blank" rel="noreferrer noopener" className="underline" title={from}>{hostOf(from)}</a>
            </span>
          )}
          {made.source === "generated" && <span className="block">{words.generated}</span>}
        </figcaption>
      )}
    </figure>
  );
}
