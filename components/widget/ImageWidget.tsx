"use client";
// A picture on the board (docs/design/picture.md; widgets.md, "Images"). The same props and chrome as WidgetFrame, but no
// sandboxed frame: there is no script in it, only our own code and an <img>: a generated picture from our own
// GET /api/images/:id, a web one straight from its address. It says ready when the picture has loaded, failed if it can't, and a
// web picture shows where it came from as a link. This file is its outside; what one does with the picture is in
// picture/Picture.tsx. Like every widget it has our own look in every course (lib/widgets/house.ts), so `tokens` isn't used.
import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from "react";
import { TYPE_SCALE } from "@/lib/board/sizes";
import { checkImageData, isMade, pictureKey } from "@/lib/images/schema";
import type { Size } from "./picture/geometry";
import { Picture } from "./picture/Picture";
import { words } from "./picture/words";
import type { WidgetFrameProps } from "./WidgetFrame";

/** The page a web picture came from, as its host: "en.wikipedia.org". */
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

/** Drawn like the board's icons: 20 px, a 1.6 px line. save: a bookmark; open: corners pulled outwards. */
const ICONS = {
  save: "M6 3.5h8a1 1 0 0 1 1 1v12l-5-3.2-5 3.2v-12a1 1 0 0 1 1-1Z",
  open: "M11.5 3.5h5v5M16.5 3.5l-6 6M8.5 16.5h-5v-5M3.5 16.5l6-6",
};
function HeadButton({ label, d, onClick }: { label: string; d: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-ink-dim hover:bg-soft hover:text-ink">
      <svg viewBox="0 0 20 20" className="h-4 w-4 fill-none stroke-current stroke-[1.6]" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
      <span className="hidden @min-[26rem]:inline">{label}</span>
    </button>
  );
}

/** The type of a box this big, as the frames have it (runtime.js, fitType): 14 to 18 px on the screen, however it is scaled. */
const typeOf = (box: Size, scale: number) => Math.min(18, Math.max(14, Math.min((box.w * scale) / 40, (box.h * scale) / 24))) / scale;

export function ImageWidget({ spec, id, interactive, size, scale: told, chrome = true, onEvent, onSave, onFocus }: WidgetFrameProps) {
  const checked = checkImageData(spec.data);
  const data = checked.ok ? checked.data : null;
  const made = data && isMade(data) ? data : null;
  // What it shows, as a key: our asset, or a web picture's address. A new one starts again from "building".
  const shown = made && `${pictureKey(made)} ${made.compare?.url ?? ""}`;
  const [result, setResult] = useState<{ of: string; state: "ready" | "failed" } | null>(null);
  const state = !checked.ok ? "failed" : shown && result?.of === shown ? result.state : "building";

  // A wrong spec never shows; he is told why. Once per reason.
  const issues = checked.ok ? null : checked.issues.join("; ");
  const failed = useRef<string | null>(null);
  const fail = useEffectEvent((error: string) => {
    if (failed.current === error) return;
    failed.current = error;
    onEvent({ type: "failed", error });
  });
  useEffect(() => { if (issues) fail(issues); }, [issues]);
  useEffect(() => { if (state === "failed" && !issues) fail("The picture didn't load."); }, [state, issues]);

  // How big it is, and how much the page scales it: a transform changes nothing the observer sees, so `told` measures again.
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ box: Size; scale: number } | null>(null);
  const measure = useEffectEvent(() => {
    const el = box.current;
    if (!el?.offsetWidth || !el.offsetHeight) return;
    const scale = Math.round((el.getBoundingClientRect().width / el.offsetWidth) * 1000) / 1000 || 1;
    const next = { box: { w: el.offsetWidth, h: el.offsetHeight }, scale };
    setRoom((r) => (r && r.scale === scale && r.box.w === next.box.w && r.box.h === next.box.h ? r : next));
  });
  useEffect(() => {
    const ro = new ResizeObserver(() => measure());
    if (box.current) ro.observe(box.current);
    const again = () => measure();
    window.addEventListener("resize", again);
    return () => { ro.disconnect(); window.removeEventListener("resize", again); };
  }, []);
  useEffect(() => { const f = requestAnimationFrame(() => measure()); return () => cancelAnimationFrame(f); }, [told]);

  const grow = TYPE_SCALE[size ?? "m"];
  const rem = room ? typeOf(room.box, room.scale) * grow : 16 * grow;
  const href = made?.source === "web" ? made.link ?? made.url : null;

  return (
    <figure data-widget={id} data-widget-status={state} className={`pic ${chrome ? "rounded-card bg-card shadow-[0_0_0_1px_var(--color-line)]" : ""}`}
      style={{ "--r": room ? `${rem}px` : `calc(${rem} * var(--px, 1px))` } as CSSProperties}
      onPointerDown={interactive ? () => onEvent({ type: "touch" }) : undefined}>
      {chrome && (
        <header className="@container flex h-9 shrink-0 items-center gap-2 border-b border-line bg-card pl-3 pr-1.5">
          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{spec.title}</h3>
          {state === "ready" && onSave && <HeadButton label={words.save} d={ICONS.save} onClick={onSave} />}
          {state === "ready" && onFocus && <HeadButton label={words.open} d={ICONS.open} onClick={onFocus} />}
        </header>
      )}
      <div ref={box} className="pic-box">
        {made && shown && state !== "failed" && (
          <Picture key={shown} data={made} id={id} marks={spec.marks ?? []} interactive={interactive} rem={rem} scale={room?.scale ?? 1} box={room?.box ?? null}
            state={state} from={href ? { href, host: hostOf(href) } : null} onEvent={onEvent}
            onLoaded={(ok) => setResult((r) => (r?.of === shown ? r : { of: shown, state: ok ? "ready" : "failed" }))} />
        )}
        {state !== "ready" && (
          <p role="status" className="pic-status" data-failed={state === "failed" || undefined}>
            {state === "failed" ? words.failed : data?.source === "web" ? words.finding : words.making}
          </p>
        )}
      </div>
    </figure>
  );
}
