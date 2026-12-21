"use client";

// One slide in a sandboxed iframe, scaled to fit whatever box it's put in.
// Inside the frame, public/slide-frame/runtime.js handles pointing, keys, maths and the render check, and talks to this
// component by postMessage. The slide itself is untrusted: see lib/slide-kit/srcdoc.ts and messages.ts.
import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from "react";
import { parseFrameMessage, type FrameMessage } from "@/lib/slide-kit/messages";
import { buildSrcdoc } from "@/lib/slide-kit/srcdoc";
import { tokenVars } from "@/lib/slide-kit/tokens";
import { CANVAS, type BBox, type FrameReport, type FrameSnapshot, type FrameTarget, type SlideFrameProps } from "@/lib/types";

const REPORT_TIMEOUT_MS = 1500;
const STEP_MS = 100;
const ANSWER_TIMEOUT_MS = 2000;
/** A slide lists what's on it once it's all in place, so a question from before that waits as long as loading can take. */
const TARGETS_TIMEOUT_MS = 5000;

export interface FrameHandle {
  /** The slide as it looks right now, and the words inside the box. null when the slide doesn't answer. */
  snapshot(bbox: BBox): Promise<FrameSnapshot | null>;
  /** Everything on the slide that can be pointed at, numbered in reading order. null when the slide doesn't answer. */
  targets(): Promise<FrameTarget[] | null>;
}
type Props = Omit<SlideFrameProps, "onKey"> & {
  ref?: Ref<FrameHandle>;
  /** repeat: the key is being held down. */
  onKey?: (key: string, repeat: boolean) => void;
  /** After targets() has been asked once: things on the slide have moved, come or gone. */
  onTargets?: (targets: FrameTarget[]) => void;
  /** Where the slide has something on it, also after targets() has been asked. See PRINT in lib/slide-kit/messages.ts. */
  onPrint?: (print: string) => void;
  /** The student took hold of one of the slide's own controls. */
  onTouch?: () => void;
  /** A pointer went down on the slide, anywhere but on one of its controls. */
  onDown?: () => void;
};

const never = () => () => {};
const readOrigin = () => window.location.origin;
const noOrigin = () => null;

export function SlideFrame(props: Props) {
  const { html, source } = props;
  // The frame needs the page's address for its policy, so it's only drawn in the browser.
  const origin = useSyncExternalStore<string | null>(never, readOrigin, noOrigin);

  // New html means a new iframe. Changing srcdoc on the old one would add a step to the browser's Back button.
  const [load, setLoad] = useState({ html, source, n: 0 });
  if (load.html !== html || load.source !== source) setLoad({ html, source, n: load.n + 1 });

  return origin ? <Frame key={load.n} {...props} origin={origin} /> : <div className={`h-full w-full ${props.className ?? ""}`} />;
}

function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A frame's own policy can't stop it from leaving for another address (`location = …`): only the page that holds it can.
 * This policy says that nothing on the page may load a frame by URL. Slides are srcdoc, which it doesn't apply to.
 */
function forbidFrameNavigation() {
  if (document.head.querySelector("meta[data-slide-frame]")) return;
  const meta = document.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = "frame-src 'none'";
  meta.dataset.slideFrame = "";
  document.head.append(meta);
}

function Frame({
  html, source, tokens, title, interactive = true, moving, highlight = null, onSelect, onTap, onTargets, onPrint, onTouch, onDown, onPlay, onReport, onKey, className, origin, ref,
}: Props & { origin: string }) {
  const [token] = useState(newToken);
  const [srcdoc] = useState(() => buildSrcdoc({ html, title, tokens }, { token, origin, source, interactive, moving }));
  const box = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const reported = useRef(false);
  /** Questions to the slide that it hasn't answered yet, by their kind and id. */
  const asked = useRef(new Map<string, { message: object; finish: (answer: unknown) => void }>());
  const [fit, setFit] = useState({ scale: 0, left: 0, top: 0 });
  const [band, setBand] = useState<BBox | null>(null);

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = el;
      const scale = Math.min(w / CANVAS.width, h / CANVAS.height);
      setFit({ scale, left: Math.round((w - CANVAS.width * scale) / 2), top: Math.round((h - CANVAS.height * scale) / 2) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const report = useEffectEvent((r: FrameReport) => {
    if (reported.current) return;
    reported.current = true;
    onReport?.(r);
  });

  const receive = useEffectEvent((message: FrameMessage) => {
    if (message.type === "report") return report(message.report);
    if (message.type === "snapshot") return asked.current.get(`snapshot ${message.id}`)?.finish(message.snapshot);
    if (message.type === "targets" && message.id !== null) return asked.current.get(`targets ${message.id}`)?.finish(message.targets);
    if (message.type === "print") return onPrint?.(message.print); // also for a slide that isn't on the screen yet
    // Whoever waits for a key to come up listens on the window, and doesn't need to know where it was pressed.
    if (message.type === "key" && message.up) return window.dispatchEvent(new KeyboardEvent("keyup", { key: message.key }));
    if (!interactive) return;
    switch (message.type) {
      case "band": return setBand(message.bbox);
      case "key": return onKey?.(message.key, !!message.repeat);
      case "touch": return onTouch?.();
      case "down": return onDown?.();
      case "play": return onPlay?.(message.play);
      case "targets": return onTargets?.(message.targets);
      case "tap": return onTap ? onTap(message.tap) : onSelect?.(message.tap.selection);
      case "select":
        setBand(null);
        return onSelect?.(message.selection);
    }
  });

  useLayoutEffect(() => {
    forbidFrameNavigation();
    const started = performance.now();
    const listen = (event: MessageEvent) => {
      if (!iframe.current || event.source !== iframe.current.contentWindow) return;
      const message = parseFrameMessage(event.data, token);
      if (message) receive(message);
    };
    window.addEventListener("message", listen);
    // Counted in short steps, so that only time in which the slide could have answered counts: a step that comes late because
    // this page was busy is still one step, and a frame in a display: none has no layout and can't check anything yet.
    let left = REPORT_TIMEOUT_MS;
    const clock = window.setInterval(() => {
      if (!iframe.current?.getClientRects().length) return;
      left -= STEP_MS;
      if (left > 0) return;
      window.clearInterval(clock);
      const ms = Math.round(performance.now() - started);
      report({ ok: false, issues: [{ kind: "error", message: "The slide didn't finish loading in time. A script may be stuck in a loop." }], ms });
    }, STEP_MS);
    return () => {
      window.removeEventListener("message", listen);
      window.clearInterval(clock);
    };
  }, [token]);

  // The frame's origin is opaque, so there is no origin to address these to. They carry nothing secret.
  const tell = (message: object) => iframe.current?.contentWindow?.postMessage(message, "*");
  useImperativeHandle(ref, () => {
    // What comes back has been checked and rebuilt by parseFrameMessage, which also makes sure it's of the kind that was asked for.
    const request = <T,>(message: { type: "snapshot" | "targets"; bbox?: BBox }, ms: number) => new Promise<T | null>((done) => {
      const id = newToken();
      const question = `${message.type} ${id}`;
      const finish = (answer: unknown) => {
        window.clearTimeout(timer);
        asked.current.delete(question);
        done(answer as T | null);
      };
      const timer = window.setTimeout(finish, ms, null);
      asked.current.set(question, { message: { ...message, id }, finish });
      tell({ ...message, id });
    });
    return {
      snapshot: (bbox) => request<FrameSnapshot>({ type: "snapshot", bbox }, ANSWER_TIMEOUT_MS),
      targets: () => request<FrameTarget[]>({ type: "targets" }, TARGETS_TIMEOUT_MS),
    };
  }, []);
  // Taken off the page, the slide can't answer any more. Whoever asked hears that now, and can ask the next frame.
  useEffect(() => {
    const open = asked.current;
    return () => { for (const { finish } of [...open.values()]) finish(null); };
  }, []);
  const tellInteractive = () => tell({ type: "interactive", value: interactive });
  const onLoad = () => {
    tellInteractive();
    // Whatever was asked while the slide was still loading went unheard.
    for (const { message } of asked.current.values()) tell(message);
  };
  useEffect(tellInteractive, [interactive]);
  const marked = highlight !== null;
  useEffect(() => {
    if (!marked) tell({ type: "clear" });
  }, [marked]);

  // While a box is being drawn, the pointer can leave the slide, and the frame stops hearing about it. The page hears instead.
  const drawing = band !== null;
  useEffect(() => {
    if (!drawing) return;
    const pass = (event: PointerEvent) => {
      const canvas = iframe.current!.getBoundingClientRect();
      const scale = canvas.width / CANVAS.width;
      const done = event.type !== "pointermove" || !(event.buttons & 1);
      tell({ type: done ? "drop" : "drag", x: (event.clientX - canvas.left) / scale, y: (event.clientY - canvas.top) / scale });
    };
    const events = ["pointermove", "pointerup", "pointercancel"] as const;
    for (const name of events) window.addEventListener(name, pass);
    return () => {
      for (const name of events) window.removeEventListener(name, pass);
    };
  }, [drawing]);

  const mark = band ?? highlight;
  return (
    // Clip, not hidden: the iframe is larger than this box before it's scaled, and a slide's scrollIntoView() would scroll a
    // hidden box, which leaves the slide out of place.
    <div ref={box} className={`relative h-full w-full overflow-clip ${className ?? ""}`}>
      <div
        className="absolute overflow-clip"
        style={{
          left: fit.left,
          top: fit.top,
          width: CANVAS.width * fit.scale,
          height: CANVAS.height * fit.scale,
          background: tokenVars(tokens)["--bg"],
        }}
      >
        <iframe
          ref={iframe}
          title={title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={srcdoc}
          width={CANVAS.width}
          height={CANVAS.height}
          tabIndex={interactive ? 0 : -1}
          inert={!interactive}
          onLoad={onLoad}
          className="block max-w-none border-0"
          style={{ transform: `scale(${fit.scale})`, transformOrigin: "0 0" }}
        />
        {mark && <Mark bbox={mark} drawing={drawing} />}
      </div>
    </div>
  );
}

/** The student's marker: yellow, with a thin dark edge on both sides so it also shows on yellow and white slides. */
function Mark({ bbox: [x0, y0, x1, y1], drawing }: { bbox: BBox; drawing: boolean }) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute rounded-md border-[3px] border-you shadow-[0_0_0_1.5px_rgb(29_35_80/0.5),inset_0_0_0_1px_rgb(29_35_80/0.3)] ${drawing ? "bg-you/15" : ""}`}
      style={{
        left: `max(2px, calc(${x0 * 100}% - 8px))`,
        top: `max(2px, calc(${y0 * 100}% - 6px))`,
        right: `max(2px, calc(${(1 - x1) * 100}% - 8px))`,
        bottom: `max(2px, calc(${(1 - y1) * 100}% - 6px))`,
      }}
    />
  );
}
