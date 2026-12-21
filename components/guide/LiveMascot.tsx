"use client";
// Drop, Arrow and Glance, drawn so that alive.ts can move them. The first frame is in the markup, so he's there before any
// script runs, and the frames take over from there. Use <Mascot>, which knows the student's choice.
import { useEffect, useId, useRef, useState } from "react";
import { animate, BODIES, drawLines, drawRound, stillLines, stillRound, type Alive, type BodyShape } from "./alive";
import type { MascotProps } from "./Mascot";

const INK = "var(--color-ink)";
const BODY = "var(--color-companion)";
/** His voice in his own colour, a little deeper so it shows on a white slide too. */
const VOICE = "color-mix(in oklab, var(--color-companion) 78%, var(--color-ink))";

export interface LiveMascotProps extends Omit<MascotProps, "shape"> {
  shape: BodyShape;
}

export function LiveMascot({ face, speaking = false, side = "right", size = 44, shape, sentence, talking, word, level }: LiveMascotProps) {
  const { d, shift, face: [cx, cy], apart, voice: [vx, vy, R] } = BODIES[shape];
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const alive = useRef<Alive | null>(null);
  // The first face stays in the markup, and the frames take over from there. It moves whatever the computer's own setting for
  // movement (user, Dec 17, 2026: docs/UI.md).
  const [first] = useState(face);
  // A new side is only a setting: starting him again would drop what he's in the middle of, such as the moment of talking that
  // came with the same step.
  const [firstSide] = useState(side);
  const lines = drawLines(stillLines(first), apart);
  const round = drawRound(stillRound(first), { smile: 0, lift: 0, doubt: 0, tilt: 0 });

  useEffect(() => {
    const el = svg.current!;
    const all = <T extends SVGElement>(part: string) => [...el.querySelectorAll<T>(`[data-part="${part}"]`)];
    const it = animate({
      turn: all<SVGGElement>("turn")[0], look: all<SVGGElement>("look")[0] ?? null, eyes: all("eye"), brows: all("brow"), mouth: all<SVGPathElement>("mouth")[0] ?? null,
      pupils: all("pupil"), arches: all("arch"), lids: all("lid"), lows: all("low"),
      voice: all<SVGGElement>("voice")[0], glow: all<SVGCircleElement>("glow")[0], rings: all("ring"), ripples: all("ripple"),
    }, shape, first, firstSide);
    alive.current = it;
    // One that is out of sight doesn't move: a long chat has one in many of its rows.
    const seen = new IntersectionObserver((entries) => it.pause(!entries.at(-1)?.isIntersecting));
    seen.observe(el);
    return () => { seen.disconnect(); it.stop(); alive.current = null; };
  }, [shape, first, firstSide]);
  useEffect(() => { alive.current?.side(side); }, [side, shape]);
  useEffect(() => { alive.current?.show(face); }, [face, shape]);
  useEffect(() => { alive.current?.voice(talking); }, [talking, shape]);
  useEffect(() => { alive.current?.level(level); }, [level, shape]);
  useEffect(() => { if (word !== undefined) alive.current?.word(); }, [word]);
  useEffect(() => { if (speaking && face !== "thinking") alive.current?.say(); }, [speaking, sentence, face]);

  return (
    <svg ref={svg} viewBox="0 0 64 64" width={size} height={size} aria-hidden data-face={face} className="block shrink-0 overflow-visible">
      <defs>
        <radialGradient id={`${id}glow`}>
          <stop offset="0.6" style={{ stopColor: BODY, stopOpacity: 0.9 }} />
          <stop offset="1" style={{ stopColor: BODY, stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      <g transform={side === "left" ? "matrix(-1 0 0 1 64 0)" : undefined}>
        <g data-part="turn" transform={shape === "glance" ? round.turn : lines.turn}>
          <g transform={`translate(${shift[0]} ${shift[1]})`} strokeLinejoin="round">
            {/* His voice, behind him. Hidden until he talks. */}
            <g data-part="voice" display="none" style={{ color: VOICE }} fill="none" stroke="currentColor">
              <circle data-part="glow" cx={vx} cy={vy} r={R} fill={`url(#${id}glow)`} stroke="none" opacity={0} />
              {/* Freefall's line widths, for the size of his round part. */}
              <circle data-part="ring" cx={vx} cy={vy} r={R} strokeWidth={0.18 * R} opacity={0} />
              <circle data-part="ring" cx={vx} cy={vy} r={R} strokeWidth={0.13 * R} opacity={0} />
              {[0, 1, 2].map((i) => <circle key={i} data-part="ripple" cx={vx} cy={vy} r={R} strokeWidth={3.4} opacity={0} />)}
            </g>
            <path d={d} fill="none" stroke="#fff" strokeWidth={8} />
            <path d={d} fill={BODY} stroke={INK} strokeWidth={4} />
            {shape === "glance" ? (
              // Round eyes with lids in his colour. Drawn mirrored on the left, so the pupils look towards the tip on both sides.
              [25, 43].map((x, i) => (
                <g key={x} transform={`translate(${x} 26)`}>
                  <clipPath id={`${id}eye${i}`}><circle r={8.6} /></clipPath>
                  <circle r={8.6} fill="#fff" stroke="#fff" strokeWidth={7} />
                  <circle data-part="pupil" cx={round.pupil.cx} cy={round.pupil.cy} r={round.pupil.r} opacity={round.pupil.opacity} fill={INK} />
                  <g clipPath={`url(#${id}eye${i})`} fill={BODY}>
                    <rect data-part="lid" x={-11} y={-12} width={22} height={round.lids[i]} transform={i ? round.tilt : undefined} />
                    <rect data-part="low" x={-11} y={round.low} width={22} height={12} />
                  </g>
                  <path data-part="arch" d="M-4.4 1.6q4.4-6 8.8 0" opacity={round.arch} fill="none" stroke={INK} strokeWidth={3.2} strokeLinecap="round" />
                  <circle r={8.6} fill="none" stroke={INK} strokeWidth={3} />
                </g>
              ))
            ) : (
              <g transform={`translate(${cx} ${cy})${side === "left" ? " scale(-1 1)" : ""}`}>
                <g data-part="look" transform={lines.look} fill="none" stroke={INK} strokeLinecap="round">
                  {lines.eyes.map((e, i) => <path key={i} data-part="eye" d={e.d} strokeWidth={e.width} />)}
                  {lines.brows.map((b, i) => <path key={i} data-part="brow" d={b.d} opacity={b.opacity} strokeWidth={2.4} />)}
                  <path data-part="mouth" d={lines.mouth} fill={INK} strokeWidth={3} />
                </g>
              </g>
            )}
          </g>
        </g>
      </g>
    </svg>
  );
}
