"use client";
// Drop and Arrow, and how they move. One face flows into the next, and no state stands still. Everything turns around the
// tip, which never moves because it points at things. Use <Mascot>, which knows the student's choice.
import { useEffect, useRef, useState } from "react";
import type { Face } from "@/lib/types";
import type { MascotProps } from "./Mascot";

const TIP = 4;
const BODY = {
  drop: { d: "M5 5 39.5 11.3A25 25 0 1 1 11.3 39.5Z", shift: 0.4, face: [36.5, 35.5], apart: 8.5 },
  arrow: { d: "M6 6 60 28 45 45 28 60Z", shift: -0.6, face: [32, 33], apart: 6.5 },
} as const;

/** An eye is an upright line and an arch across it: how high the line is, how wide the arch and how far it bends, and how thick both are. */
interface EyeShape { wide: number; high: number; arch: number; thick: number }
const OPEN: EyeShape = { wide: 0, high: 2.5, arch: 0, thick: 3.4 };
const SMILING: EyeShape = { wide: 3, high: 0, arch: 4.5, thick: 3.4 };
const DOT: EyeShape = { wide: 0, high: 0.01, arch: 0, thick: 5 };
const EYES: Record<Face, EyeShape> = { attentive: OPEN, curious: OPEN, pleased: SMILING, puzzled: OPEN, thinking: DOT };

/** What travels from one face to the next. A mouth is a curve with four points, so each can turn into any other. */
interface Pose { lean: number; eyeY: number; rightUp: number; browL: number; browR: number; l1: number; l2: number; r1: number; r2: number; browArch: number; mouth: number[] }
const CALM = { browL: 0, browR: 0, l1: -6, l2: -6, r1: -6, r2: -6, browArch: 0, rightUp: 0, eyeY: -1.5 };
const POSES: Record<Face, Pose> = {
  attentive: { ...CALM, lean: 0, mouth: [-3.8, 6.2, -1.3, 8.1, 1.3, 8.1, 3.8, 6.2] },
  curious: { ...CALM, lean: -3.5, browR: 1, r1: -9.5, r2: -9.5, browArch: -2.2, rightUp: 1, mouth: [-1.2, 7.5, -0.4, 7.5, 0.4, 7.5, 1.2, 7.5] },
  pleased: { ...CALM, lean: 3, eyeY: -1, mouth: [-5, 5.5, -1.7, 8.8, 1.7, 8.8, 5, 5.5] },
  puzzled: { ...CALM, lean: 5, browL: 1, browR: 1, l1: -7.8, l2: -9.6, r1: -9.6, r2: -7.8, mouth: [-4.5, 8.6, -1.6, 3.6, 1.4, 11, 4.5, 6.4] },
  thinking: { ...CALM, lean: -5, eyeY: -4, mouth: [-1, 8, 0.3, 8, 1.7, 8, 3, 8] },
};

const TALK = 1.5, CHANGE = 0.3, BLINK = 0.17;
const between = (a: number, b: number) => a + Math.random() * (b - a);
const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const n = (x: number) => x.toFixed(2);

/** A value on its way somewhere. It arrives without swinging past, because bouncing pulls the eye off the slide. */
class Glide {
  v = 0;
  constructor(public at: number, private pace: number, public to = at) {}
  step(dt: number) {
    const pull = this.pace * this.pace * (this.to - this.at) - 2 * this.pace * this.v;
    this.v += pull * dt;
    this.at += this.v * dt;
    return this.at;
  }
}

interface Parts { turn: SVGGElement; look: SVGGElement; eyes: SVGPathElement[]; brows: SVGPathElement[]; mouth: SVGPathElement }
type Frame = Pose & { eye: EyeShape; open: number; jaw: number; gazeX: number; gazeY: number; breath: number };

/** The attributes of one frame. Also what the first render uses, so the companion is there before any script runs. */
function draw(f: Frame, apart: number) {
  const eye = (side: -1 | 1) => {
    const x = side * apart, y = f.eyeY - (side > 0 ? f.rightUp : 0);
    // A closing eye gets flat first and only then wide, so it ends as a short line and never goes through a slanted one.
    const wide = f.eye.wide + (Math.max(f.eye.wide, 2.4) - f.eye.wide) * smooth((0.35 - f.open) / 0.3);
    const [high, arch] = [f.eye.high * f.open, f.eye.arch * f.open];
    const middle = y - arch / 2;
    return {
      d: `M${n(x)} ${n(middle + high)}V${n(middle - high)}M${n(x - wide)} ${n(y)}Q${n(x)} ${n(y - arch)} ${n(x + wide)} ${n(y)}`,
      width: n(2.5 + (f.eye.thick - 2.5) * f.open),
    };
  };
  const [x0, y0, x1, y1, x2, y2, x3, y3] = f.mouth;
  return {
    turn: `translate(${TIP} ${TIP}) rotate(${n(f.lean)}) scale(${f.breath.toFixed(4)}) translate(${-TIP} ${-TIP})`,
    look: `translate(${n(f.gazeX)} ${n(f.gazeY)})`,
    eyes: [eye(-1), eye(1)],
    brows: [
      { d: `M${n(-apart - 3)} ${n(f.l1)}L${n(-apart + 3)} ${n(f.l2)}`, opacity: n(f.browL) },
      { d: `M${n(apart - 3)} ${n(f.r1)}Q${n(apart)} ${n((f.r1 + f.r2) / 2 + f.browArch)} ${n(apart + 3)} ${n(f.r2)}`, opacity: n(f.browR) },
    ],
    // The lower lip is the same curve, further down. It keeps its expression while it talks.
    mouth: `M${n(x0)} ${n(y0)}C${n(x1)} ${n(y1)} ${n(x2)} ${n(y2)} ${n(x3)} ${n(y3)}C${n(x2 + 0.4)} ${n(y2 + f.jaw)} ${n(x1 - 0.4)} ${n(y1 + f.jaw)} ${n(x0)} ${n(y0)}Z`,
  };
}
const still = (face: Face): Frame => ({ ...POSES[face], eye: EYES[face], open: 1, jaw: 0, gazeX: 0, gazeY: 0, breath: 1 });

function animate(parts: Parts, apart: number, first: Face, toTip: -1 | 1) {
  const keys = ["lean", "eyeY", "rightUp", "browL", "browR", "l1", "l2", "r1", "r2", "browArch"] as const;
  const pose = Object.fromEntries(keys.map((k) => [k, new Glide(POSES[first][k], k === "lean" ? 8 : 15)])) as Record<(typeof keys)[number], Glide>;
  const mouth = POSES[first].mouth.map((v) => new Glide(v, 15));
  const gazeX = new Glide(0, 13), gazeY = new Glide(0, 13), jaw = new Glide(0, 38);
  let face = first, eye = EYES[first], lids = { from: -9, takes: BLINK }, talkFrom = -9, nextBlink = between(1.2, 3.5), nextLook = between(1.5, 3), t = 0, raf = 0, last = 0, skipped = false;

  const lookAt = (x: number, y: number, hold: number) => { gazeX.to = x; gazeY.to = y; nextLook = t + hold; };
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    // Nothing quick is going on: every second frame is enough for breathing.
    const busy = t - talkFrom < TALK + 0.4 || t - lids.from < 0.9 || t > nextBlink;
    if (!busy && !skipped) { skipped = true; return; }
    skipped = false;
    const passed = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    t += passed;

    if (t > nextBlink) { lids = { from: t, takes: BLINK }; nextBlink = t + (Math.random() < 0.15 ? 0.32 : between(2.4, 6.5)); }
    if (t > nextLook) {
      // Someone who thinks looks up and away, and wanders there. Otherwise it rests on you, or on what the tip is on.
      if (face === "thinking") lookAt(between(1.2, 2.6) * (Math.random() < 0.3 ? -1 : 1), between(-1.6, -0.6), between(0.9, 2));
      else lookAt(...(Math.random() < 0.5 ? [0, 0] as const : [toTip * between(0.7, 1.4), between(-1.2, -0.4)] as const), between(1.8, 4.5));
    }
    const shut = (t - lids.from) / lids.takes;
    const open = shut >= 1 ? 1 : 1 - 0.96 * (shut < 0.4 ? smooth(shut / 0.4) : 1 - smooth((shut - 0.55) / 0.45));
    if (shut >= 0.45) eye = EYES[face]; // the new eyes come while they are closed
    const said = t - talkFrom;
    jaw.to = said < TALK ? Math.max(0, Math.sin(said * 19) * 0.6 + Math.sin(said * 12.3 + 0.8) * 0.5) * 5 * smooth((TALK - said) / 0.3) : 0;

    // Short steps keep the glides steady after a slow frame.
    const steps = Math.max(1, Math.ceil(passed / 0.012));
    for (let i = 0; i < steps; i++) for (const g of [...Object.values(pose), ...mouth, gazeX, gazeY, jaw]) g.step(passed / steps);
    const at = Object.fromEntries(keys.map((k) => [k, pose[k].at])) as unknown as Pose;
    const a = draw({
      ...at, lean: at.lean + 0.9 * Math.sin(t * 1.15) + 0.4 * Math.sin(t * 0.47), mouth: mouth.map((g) => g.at), eye, open,
      jaw: Math.max(0, jaw.at), gazeX: gazeX.at, gazeY: gazeY.at, breath: 1 + 0.013 * Math.sin(t * 1.5),
    }, apart);
    parts.turn.setAttribute("transform", a.turn);
    parts.look.setAttribute("transform", a.look);
    a.eyes.forEach((e, i) => { parts.eyes[i].setAttribute("d", e.d); parts.eyes[i].setAttribute("stroke-width", e.width); });
    a.brows.forEach((b, i) => { parts.brows[i].setAttribute("d", b.d); parts.brows[i].setAttribute("opacity", b.opacity); });
    parts.mouth.setAttribute("d", a.mouth);
  };
  raf = requestAnimationFrame(frame);

  return {
    show(next: Face) {
      if (next === face) return;
      face = next;
      for (const k of keys) pose[k].to = POSES[next][k];
      mouth.forEach((g, i) => { g.to = POSES[next].mouth[i]; });
      lids = { from: t, takes: CHANGE };
      nextBlink = t + between(2, 5);
      if (next === "thinking") lookAt(2.2, -1.2, 1.2);
    },
    /** Looks at the student first, then at the thing. */
    say() { talkFrom = t; lookAt(-toTip * 0.9, 1.1, 0.8); },
    stop: () => cancelAnimationFrame(raf),
  };
}

export interface LiveMascotProps extends Omit<MascotProps, "shape"> {
  shape: keyof typeof BODY;
}

export function LiveMascot({ face, speaking = false, side = "right", size = 44, shape, sentence }: LiveMascotProps) {
  const { d, shift, face: [cx, cy], apart } = BODY[shape];
  const svg = useRef<SVGSVGElement>(null);
  const alive = useRef<ReturnType<typeof animate> | null>(null);
  // The first face stays in the markup, and the frames take over from there. Without movement the markup changes instead.
  const [first] = useState(face);
  const [calm, setCalm] = useState(false);
  const a = draw(still(calm ? face : first), apart);

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const set = () => setCalm(query.matches);
    set();
    query.addEventListener("change", set);
    return () => query.removeEventListener("change", set);
  }, []);
  useEffect(() => {
    if (calm || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const all = <T extends SVGElement>(part: string) => [...svg.current!.querySelectorAll<T>(`[data-part="${part}"]`)];
    const it = animate({ turn: all<SVGGElement>("turn")[0], look: all<SVGGElement>("look")[0], eyes: all("eye"), brows: all("brow"), mouth: all<SVGPathElement>("mouth")[0] }, apart, first, side === "right" ? -1 : 1);
    alive.current = it;
    return () => { it.stop(); alive.current = null; };
  }, [apart, first, side, calm]);
  useEffect(() => { alive.current?.show(face); }, [face, side, calm, apart]);
  useEffect(() => { if (speaking && face !== "thinking") alive.current?.say(); }, [speaking, sentence, face]);

  return (
    <svg ref={svg} viewBox="0 0 64 64" width={size} height={size} aria-hidden data-face={face} className="block shrink-0 overflow-visible">
      <g transform={side === "left" ? "matrix(-1 0 0 1 64 0)" : undefined}>
        <g data-part="turn" transform={a.turn}>
          <g transform={`translate(${shift} ${shift})`} strokeLinejoin="round">
            <path d={d} fill="none" stroke="#fff" strokeWidth={8} />
            <path d={d} fill="var(--color-companion)" stroke="var(--color-ink)" strokeWidth={4} />
            <g transform={`translate(${cx} ${cy})${side === "left" ? " scale(-1 1)" : ""}`}>
              <g data-part="look" transform={a.look} fill="none" stroke="var(--color-ink)" strokeLinecap="round">
                {a.eyes.map((e, i) => <path key={i} data-part="eye" d={e.d} strokeWidth={e.width} />)}
                {a.brows.map((b, i) => <path key={i} data-part="brow" d={b.d} opacity={b.opacity} strokeWidth={2.4} />)}
                <path data-part="mouth" d={a.mouth} fill="var(--color-ink)" strokeWidth={3} />
              </g>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
