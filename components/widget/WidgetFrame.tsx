"use client";
// One widget, in a frame of its own (docs/design/board.md, "The widget protocol, v1"). Inside the frame,
// public/widget-frame/runtime.js runs the widget and talks to this component by postMessage. A lab's script is untrusted:
// see lib/widgets/srcdoc.ts and messages.ts.
import { useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { TYPE_SCALE } from "@/lib/board/sizes";
import type { TextSize, WidgetEvent, WidgetSpec } from "@/lib/board/types";
import { tokenVars } from "@/lib/slide-kit/tokens";
import { HOUSE_TOKENS } from "@/lib/widgets/house";
import { fetchLabAssets } from "@/lib/assets/client";
import type { CreditLine } from "@/lib/assets/credit";
import type { HandedAsset } from "@/lib/assets/types";
import { parseWidgetMessage, type WidgetFrameMessage } from "@/lib/widgets/messages";
import { buildWidgetDoc, isDeep } from "@/lib/widgets/srcdoc";
import { ImageWidget } from "./ImageWidget";
import { WidgetChannel } from "./channel";
import { PATIENCE, PATIENCE_3D, readyClock } from "./clock";
import { Credits } from "./Credits";
import { WidgetHeader } from "./WidgetHeader";

export interface WidgetFrameProps {
  spec: WidgetSpec;
  /** Its id on the board, or in the library. */
  id: string;
  /** false: shown, not playable (a preview). */
  interactive: boolean;
  /** The size of the type inside it, as for text on the board (lib/board/sizes.ts); left out, its own. */
  size?: TextSize;
  /**
   * How much the page scales it, when the page scales it with a transform (the board). The frame measures the scale itself,
   * but a transform changes nothing it can observe, so a new value here makes it measure again and fit its type.
   */
  scale?: number;
  /** The standard frame around it: title, building, failed, save, open alone. The board's own chrome hides it when false. */
  chrome?: boolean;
  onEvent: (e: WidgetEvent) => void;
  onSave?: () => void;
  onFocus?: () => void;
}

// COPY: the frame around every widget.
const WORDS = {
  save: "Save to my library",
  focus: "Open alone",
  building: "Getting it ready",
  late: "This is taking longer than usual.",
  failed: "This one didn't work.",
};

const STEP_MS = 100;
const TIMED_OUT = "It didn't get ready in time. A script may be stuck, or too slow.";

const never = () => () => {};
const readOrigin = () => window.location.origin;
const noOrigin = () => null;

function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** As SlideFrame does: nothing on the page may load a frame by URL, so a frame can't leave for another address. */
function forbidFrameNavigation() {
  if (document.head.querySelector("meta[data-slide-frame], meta[data-widget-frame]")) return;
  const meta = document.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = "frame-src 'none'";
  meta.dataset.widgetFrame = "";
  document.head.append(meta);
}

type Status = { state: "building"; late?: boolean } | { state: "ready" } | { state: "failed"; error: string };

/** Fills its parent. */
export function WidgetFrame(props: WidgetFrameProps) {
  // A picture runs no script, so it needs no sandboxed frame: same props, same outside (components/widget/ImageWidget.tsx).
  if (props.spec.kind === "image") return <ImageWidget {...props} />;
  return <Script {...props} />;
}

function Script(props: WidgetFrameProps) {
  // The frame needs the page's address for its policy, so it's only drawn in the browser.
  const origin = useSyncExternalStore<string | null>(never, readOrigin, noOrigin);
  // Another widget, or the same one written again, is a new frame: its script starts from the beginning.
  const key = JSON.stringify(props.spec);
  const [load, setLoad] = useState({ key, n: 0 });
  if (load.key !== key) setLoad({ key, n: load.n + 1 });
  return <Framed key={load.n} {...props} origin={origin} />;
}

function Framed({ spec, id, interactive, size, scale, chrome = true, onEvent, onSave, onFocus, origin }: WidgetFrameProps & { origin: string | null }) {
  const [status, setStatus] = useState<Status>({ state: "building" });
  const [credits, setCredits] = useState<CreditLine[]>([]);
  return (
    <div
      className={`flex h-full w-full flex-col overflow-hidden ${chrome ? "rounded-card bg-card shadow-[0_0_0_1px_var(--color-line)]" : ""}`}
      data-widget-status={status.state}
    >
      {chrome && <Header title={spec.title} onSave={onSave} onFocus={onFocus} />}
      <div className="relative min-h-0 flex-1" style={{ background: tokenVars(HOUSE_TOKENS)["--bg"] }}>
        {origin && (
          <Frame
            spec={spec}
            id={id}
            interactive={interactive}
            size={size}
            scale={scale}
            origin={origin}
            hidden={chrome && status.state !== "ready"}
            onCredits={setCredits}
            onEvent={(e) => {
              if (e.type === "late") setStatus({ state: "building", late: true });
              if (e.type === "ready") setStatus({ state: "ready" });
              if (e.type === "failed") setStatus({ state: "failed", error: e.error });
              onEvent(e);
            }}
          />
        )}
        {chrome && status.state === "building" && <Building late={!!status.late} />}
        {chrome && status.state === "failed" && <Failed error={status.error} />}
      </div>
      {credits.length > 0 && status.state === "ready" && <Credits lines={credits} />}
    </div>
  );
}

function Frame({ spec, id, interactive, size, scale, origin, hidden, onEvent, onCredits }: {
  spec: WidgetSpec; id: string; interactive: boolean; size?: TextSize; scale?: number; origin: string; hidden: boolean;
  onEvent: (e: WidgetEvent) => void; onCredits: (lines: CreditLine[]) => void;
}) {
  const channel = useContext(WidgetChannel);
  const [token] = useState(newToken);
  const [srcdoc] = useState(() => buildWidgetDoc(spec, { token, origin, interactive }));
  const box = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const said = useRef<"ready" | "failed" | null>(null);
  const gaveUp = useRef(false);
  // A 3D lab's assets (lib/assets): fetched by the page while the frame loads, handed in once both are there.
  const deep = isDeep(spec);
  const [names] = useState<string[]>(() => (deep && Array.isArray(spec.data.assets) ? spec.data.assets.map(String) : []));
  const assets = useRef<{ list: HandedAsset[] | null; loaded: boolean; sent: boolean }>({ list: null, loaded: false, sent: false });
  const hand = useCallback(() => {
    const a = assets.current;
    const to = iframe.current?.contentWindow;
    if (a.sent || !a.loaded || !a.list || !to) return;
    a.sent = true;
    to.postMessage({ type: "assets", assets: a.list }, "*", a.list.map((x) => x.bytes));
    a.list = null; // transferred: the page keeps no copy
  }, []);

  const receive = useEffectEvent((m: WidgetFrameMessage) => {
    if (m.type === "key") {
      // The page listens for its keys on the window, so they go there as if they had been pressed on the page.
      window.dispatchEvent(new KeyboardEvent(m.up ? "keyup" : "keydown", { key: m.key, code: m.code, repeat: m.repeat, bubbles: true, cancelable: true }));
      return;
    }
    if (m.type === "touch") {
      if (interactive) onEvent(m);
      return;
    }
    // Step 2: state, mark and parts go straight to the page and don't change ready or failed.
    if (m.type !== "ready" && m.type !== "failed") {
      if (said.current === "failed") return;
      channel?.event(id, m);
      onEvent(m);
      return;
    }
    // Ready once, failed once, and nothing after failed: a widget that broke while they played with it stays broken. Only one
    // the page gave up waiting for never said so itself: when it comes up after all, it's there.
    const waitedFor = m.type === "ready" && gaveUp.current;
    if (!waitedFor && (said.current === "failed" || (m.type === "ready" && said.current === "ready"))) return;
    gaveUp.current = m.type === "failed" && m.error === TIMED_OUT;
    said.current = m.type;
    channel?.event(id, m);
    onEvent(m);
  });

  const named = useEffectEvent(onCredits);
  const sayLate = useEffectEvent(() => onEvent({ type: "late" }));

  useLayoutEffect(() => {
    forbidFrameNavigation();
    const listen = (event: MessageEvent) => {
      if (!iframe.current || event.source !== iframe.current.contentWindow) return;
      const message = parseWidgetMessage(event.data, token);
      if (message) receive(message);
    };
    window.addEventListener("message", listen);
    // Counted in short steps, so only time in which the widget could have answered counts: a frame in a display: none has
    // no layout and can't draw anything yet.
    const waited = readyClock(deep ? PATIENCE_3D : PATIENCE);
    const clock = window.setInterval(() => {
      if (said.current) return window.clearInterval(clock);
      if (!iframe.current?.getClientRects().length) return;
      if (names.length && !assets.current.sent) return;
      const now = waited(STEP_MS);
      if (now === "late") sayLate();
      if (now !== "failed") return;
      window.clearInterval(clock);
      receive({ type: "failed", error: TIMED_OUT });
    }, STEP_MS);
    return () => {
      window.removeEventListener("message", listen);
      window.clearInterval(clock);
    };
  }, [token, deep, names]);

  useEffect(() => {
    if (!names.length) return;
    const stop = new AbortController();
    fetchLabAssets(names, stop.signal).then(
      ({ assets: list, credits }) => {
        assets.current.list = list;
        named(credits);
        hand();
      },
      (e: unknown) => {
        if (!stop.signal.aborted) receive({ type: "failed", error: e instanceof Error ? e.message : "The lab's assets couldn't be fetched." });
      },
    );
    return () => stop.abort();
  }, [names, hand]);

  // The frame's origin is opaque, so there is no origin to address these to. They carry nothing secret.
  const tell = (message: object) => iframe.current?.contentWindow?.postMessage(message, "*");

  // His set and call reach this frame through the board's hub. They carry the token, which only runtime.js knows in there.
  useEffect(() => channel?.attach(id, { send: (c) => iframe.current?.contentWindow?.postMessage({ ...c, token }, "*") }), [channel, id, token]);

  /** How much the page shrinks or grows the frame (a board drawn smaller than its own size), so its type stays readable. */
  const tellScale = useCallback(() => {
    const el = box.current;
    if (!el || !el.offsetWidth) return;
    const scale = el.getBoundingClientRect().width / el.offsetWidth;
    if (Number.isFinite(scale) && scale > 0) iframe.current?.contentWindow?.postMessage({ type: "scale", value: Math.round(scale * 1000) / 1000 }, "*");
  }, []);
  useEffect(tellScale, [scale, tellScale]);
  useEffect(() => {
    const observer = new ResizeObserver(() => tellScale());
    if (box.current) observer.observe(box.current);
    window.addEventListener("resize", tellScale);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", tellScale);
    };
  }, [tellScale]);

  const tellInteractive = () => tell({ type: "interactive", value: interactive });
  useEffect(tellInteractive, [interactive]);
  // The type size: told once it has loaded, and again when it changes (runtime.js glides the type to it).
  const tellSize = () => tell({ type: "size", value: TYPE_SCALE[size ?? "m"] });
  useEffect(tellSize, [size]);
  const onLoad = () => {
    tellInteractive();
    tellScale();
    assets.current.loaded = true;
    hand();
    tellSize();
  };

  return (
    <div ref={box} className="absolute inset-0">
      <iframe
        ref={iframe}
        title={spec.title}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={srcdoc}
        tabIndex={interactive ? 0 : -1}
        inert={!interactive}
        onLoad={onLoad}
        className={`block h-full w-full border-0 transition-opacity duration-300 ${hidden ? "opacity-0" : "opacity-100"}`}
      />
    </div>
  );
}

function Header({ title, onSave, onFocus }: { title: string; onSave?: () => void; onFocus?: () => void }) {
  return (
    <WidgetHeader title={title}>
      {onSave && (
        <HeaderButton label={WORDS.save} onClick={onSave}>
          <path d="M6 3.5h8a1 1 0 0 1 1 1v12l-5-3.2-5 3.2v-12a1 1 0 0 1 1-1Z" />
        </HeaderButton>
      )}
      {onFocus && (
        <HeaderButton label={WORDS.focus} onClick={onFocus}>
          <path d="M11.5 3.5h5v5M16.5 3.5l-6 6M8.5 16.5h-5v-5M3.5 16.5l6-6" />
        </HeaderButton>
      )}
    </WidgetHeader>
  );
}

function HeaderButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-ink-dim hover:bg-soft hover:text-ink"
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4 fill-none stroke-current stroke-[1.6]" style={{ strokeLinecap: "round", strokeLinejoin: "round" }} aria-hidden>
        {children}
      </svg>
      <span className="hidden @min-[26rem]:inline">{label}</span>
    </button>
  );
}

function Building({ late }: { late: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3" role="status">
      <div className="h-1 w-24 overflow-hidden rounded-full bg-soft">
        <div className="h-full w-1/3 animate-[widget-building_1.6s_ease-in-out_infinite] rounded-full bg-line" />
      </div>
      <p className="text-xs text-ink-dim">{late ? WORDS.late : WORDS.building}</p>
      <style>{"@keyframes widget-building{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}"}</style>
    </div>
  );
}

function Failed({ error }: { error: string }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-card/90 p-4" role="alert" title={error}>
      <p className="flex items-center gap-2 text-sm font-medium text-failed-ink">
        <span className="h-2 w-2 shrink-0 rounded-full bg-failed" aria-hidden />
        {WORDS.failed}
      </p>
    </div>
  );
}
