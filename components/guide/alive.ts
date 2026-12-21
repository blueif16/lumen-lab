// How the companion moves. Only LiveMascot uses this; everyone else uses <Mascot>.
//
// - One face flows into the next, and no state stands still: he breathes, sways, blinks and looks around.
// - Small expressions come and go by themselves on a slow cycle (a smile, a raised brow, a "hmm", a nod), never because of the
//   pointer (user, Dec 20: "it just needs to keep on moving").
// - While he talks, his voice is around him, after Freefall's buddy (~/freefall, BuddyViews.swift: two rings around its round
//   part that follow the voice, with 40 ms attack and 180 ms release, and a soft glow in its colour), baked around the
//   cursor, with the rings drawn as two soft, uneven liquid outlines instead of circles (user, Dec 20: "this circle ripple is
//   just so lacking in taste"): they and the glow swell with his voice (nothing else around him: no ripples), and his mouth, brows and head
//   go with the beat. It starts and stops with his voice when the page gives it (talking, word, level), and otherwise for a
//   moment each time he says something new.
//
// Everything turns around the tip, which never moves because it points at things. All the companions on a page share one
// animation frame, and one that is out of sight doesn't move at all.
import type { Face } from "@/lib/types";

export type BodyShape = "drop" | "arrow" | "glance";

export const TIP = 4;

export interface Body {
  d: string;
  /** Moves the drawing so that the tip of its dark outline is at TIP, TIP. */
  shift: readonly [number, number];
  /** Drop and Arrow: the middle of the face, and how far each eye is from it. */
  face: readonly [number, number];
  apart: number;
  /** The round part of him his voice goes around: its centre and radius. */
  voice: readonly [number, number, number];
}

export const BODIES: Record<BodyShape, Body> = {
  drop: { d: "M5 5 39.5 11.3A25 25 0 1 1 11.3 39.5Z", shift: [0.4, 0.4], face: [36.5, 35.5], apart: 8.5, voice: [36.4, 36.4, 25] },
  arrow: { d: "M6 6 60 28 45 45 28 60Z", shift: [-0.6, -0.6], face: [32, 33], apart: 6.5, voice: [33, 33, 22] },
  glance: { d: "M7 5V52L19 42 27 59 37 54.5 29.5 38.5H47Z", shift: [-1.6, 0.6], face: [34, 26], apart: 9, voice: [29, 31, 23] },
};

/* ---------- small helpers ---------- */

const between = (a: number, b: number) => a + Math.random() * (b - a);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const n = (x: number) => x.toFixed(2);
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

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

/* ---------- Drop and Arrow: a face of a few lines ---------- */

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
const POSE_KEYS = ["lean", "eyeY", "rightUp", "browL", "browR", "l1", "l2", "r1", "r2", "browArch"] as const;

/**
 * What comes and goes on top of the face: a smile, brows that lift, a doubt that pulls one side, and a tilt of the head in
 * degrees. The moods that come by themselves and the beats of his voice both move these.
 */
interface Mood { smile: number; lift: number; doubt: number; tilt: number }
const NO_MOOD: Mood = { smile: 0, lift: 0, doubt: 0, tilt: 0 };

function withMood(p: Pose, m: Mood): Pose {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = p.mouth;
  const { smile: s, lift: l, doubt: d } = m;
  return {
    ...p,
    lean: p.lean + m.tilt,
    eyeY: p.eyeY - 0.6 * l,
    browL: Math.max(p.browL, 0.9 * l),
    browR: Math.max(p.browR, 0.9 * Math.max(l, d)),
    l1: p.l1 - 2 * l, l2: p.l2 - 2 * l,
    r1: p.r1 - 2 * l - 1.8 * d, r2: p.r2 - 2 * l - 0.6 * d,
    browArch: p.browArch - 1.4 * d,
    rightUp: p.rightUp + 0.6 * d,
    // A smile lifts the corners and widens the mouth; a doubt pulls it to one side, one corner down and the other up.
    mouth: [x0 - 0.7 * s + 0.9 * d, y0 - 1.7 * s + 1.1 * d, x1 + 0.9 * d, y1 + 0.5 * s + 0.3 * d, x2 + 0.9 * d, y2 + 0.5 * s - 0.3 * d, x3 + 0.7 * s + 0.9 * d, y3 - 1.7 * s - 1.3 * d],
  };
}

type Frame = Pose & { eye: EyeShape; open: number; jaw: number; gazeX: number; gazeY: number; breath: number };

const turnOf = (lean: number, breath: number) => `translate(${TIP} ${TIP}) rotate(${n(lean)}) scale(${breath.toFixed(4)}) translate(${-TIP} ${-TIP})`;

/** The attributes of one frame of a line face. Also what the first render uses, so he's there before any script runs. */
export function drawLines(f: Frame, apart: number) {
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
    turn: turnOf(f.lean, f.breath),
    look: `translate(${n(f.gazeX)} ${n(f.gazeY)})`,
    eyes: [eye(-1), eye(1)],
    brows: [
      { d: `M${n(-apart - 3)} ${n(f.l1)}L${n(-apart + 3)} ${n(f.l2)}`, opacity: n(clamp01(f.browL)) },
      { d: `M${n(apart - 3)} ${n(f.r1)}Q${n(apart)} ${n((f.r1 + f.r2) / 2 + f.browArch)} ${n(apart + 3)} ${n(f.r2)}`, opacity: n(clamp01(f.browR)) },
    ],
    // The lower lip is the same curve, further down. It keeps its expression while it talks.
    mouth: `M${n(x0)} ${n(y0)}C${n(x1)} ${n(y1)} ${n(x2)} ${n(y2)} ${n(x3)} ${n(y3)}C${n(x2 + 0.4)} ${n(y2 + f.jaw)} ${n(x1 - 0.4)} ${n(y1 + f.jaw)} ${n(x0)} ${n(y0)}Z`,
  };
}
export const stillLines = (face: Face): Frame => ({ ...POSES[face], eye: EYES[face], open: 1, jaw: 0, gazeX: 0, gazeY: 0, breath: 1 });

/* ---------- Glance: round eyes with lids ---------- */

/** Where the pupils look and how big they are, how far each top lid comes down (from the top of the eye), how the right one slants, and where the lower lid is. */
interface Round { px: number; py: number; pr: number; lidL: number; lidR: number; tilt: number; low: number }
const ROUND: Record<Face, Round> = {
  attentive: { px: -2.6, py: -2.4, pr: 3.8, lidL: 5.6, lidR: 5.6, tilt: 0, low: 9.5 },
  curious: { px: -2.6, py: -2.4, pr: 4.6, lidL: 2, lidR: 2, tilt: 0, low: 9.5 },
  pleased: { px: -2.6, py: -2.4, pr: 3.8, lidL: 2, lidR: 2, tilt: 0, low: 9.5 },
  puzzled: { px: -2.6, py: -2.4, pr: 3.8, lidL: 4.5, lidR: 11, tilt: 8, low: 9.5 },
  thinking: { px: 2.6, py: -3, pr: 3.8, lidL: 2, lidR: 2, tilt: 0, low: 4 },
};
const ROUND_KEYS = ["px", "py", "pr", "lidL", "lidR", "tilt", "low"] as const;
/** A top lid this far down closes the eye. */
const SHUT = 21.5;
/** His pupils move further than the lines of the other faces. */
const ROUND_GAZE = 2.4;

type RoundFrame = Round & { smiling: boolean; open: number; gazeX: number; gazeY: number; lean: number; breath: number };

export function drawRound(f: RoundFrame, m: Mood) {
  const lid = (h: number) => {
    const up = h + (Math.min(h, 2) - h) * clamp01(m.lift);
    return up + (SHUT - up) * (1 - f.open);
  };
  const right = Math.max(f.lidR, f.lidR + (9 - f.lidR) * clamp01(m.doubt));
  return {
    turn: turnOf(f.lean + m.tilt, f.breath),
    pupil: { cx: n(f.px + f.gazeX), cy: n(f.py + f.gazeY), r: n(f.pr + 0.5 * clamp01(m.lift)), opacity: f.smiling ? "0" : "1" },
    arch: f.smiling ? "1" : "0",
    lids: [n(lid(f.lidL)), n(lid(right))],
    tilt: `rotate(${n(f.tilt + 7 * clamp01(m.doubt))})`,
    low: n(f.low),
  };
}
export const stillRound = (face: Face): RoundFrame => ({ ...ROUND[face], smiling: face === "pleased", open: 1, gazeX: 0, gazeY: 0, lean: POSES[face].lean, breath: 1 });

/* ---------- the moods that come by themselves ---------- */

interface Spell { mood: Partial<Mood>; holds: [number, number]; eyes?: "smiling"; look?: "up" | "tip"; nod?: boolean }
const SMILE: Spell = { mood: { smile: 0.9, tilt: 1.5 }, holds: [1.6, 3] };
const GLAD: Spell = { mood: { smile: 1, tilt: 2 }, holds: [1.3, 2.2], eyes: "smiling" };
const INTERESTED: Spell = { mood: { lift: 0.75, tilt: -2.5 }, holds: [1.2, 2.2], look: "tip" };
const FLASH: Spell = { mood: { lift: 1 }, holds: [0.35, 0.5] };
const HMM: Spell = { mood: { doubt: 1, tilt: -2 }, holds: [1.4, 2.6], look: "up" };
const NOD: Spell = { mood: { smile: 0.4 }, holds: [1.1, 1.3], nod: true };
/** Each face has its own: pleased doesn't doubt, and someone thinking only wonders. */
const SPELLS: Record<Face, Spell[]> = {
  attentive: [SMILE, GLAD, INTERESTED, FLASH, HMM, NOD],
  curious: [SMILE, FLASH, HMM, NOD],
  pleased: [SMILE, FLASH, NOD, GLAD],
  puzzled: [HMM, INTERESTED, FLASH],
  thinking: [HMM, { mood: { doubt: -0.8, tilt: 1.5 }, holds: [1.4, 2.4], look: "up" }],
};

/* ---------- one clock for all of them ---------- */

const running = new Set<(now: number) => void>();
let frameId = 0;
function tick(now: number) {
  frameId = running.size ? requestAnimationFrame(tick) : 0;
  for (const f of running) f(now);
}
function join(f: (now: number) => void) {
  running.add(f);
  if (!frameId) frameId = requestAnimationFrame(tick);
}

/* ---------- him ---------- */

/** The elements the frames change. Line faces have look, eyes, brows and mouth; Glance has pupils, arches, lids and lows. */
export interface Parts {
  turn: SVGGElement;
  look: SVGGElement | null; eyes: SVGPathElement[]; brows: SVGPathElement[]; mouth: SVGPathElement | null;
  pupils: SVGCircleElement[]; arches: SVGPathElement[]; lids: SVGRectElement[]; lows: SVGRectElement[];
  voice: SVGGElement; glow: SVGCircleElement; rings: SVGPathElement[];
}

export interface Alive {
  show(face: Face): void;
  /** He moved to the other side of his tip. Never a new start: what he's in the middle of goes on. */
  side(side: "right" | "left"): void;
  /** He says something new. Without his voice, that's a moment of talking. */
  say(): void;
  /** His voice is sounding now (true), isn't (false), or the page can't tell (undefined). */
  voice(on: boolean | undefined): void;
  /** His voice reached the next word. */
  word(): void;
  /** How loud his voice is, 0 to 1, read every frame. */
  level(get: (() => number | undefined) | undefined): void;
  /** Out of sight: no frames until it's back. */
  pause(off: boolean): void;
  stop(): void;
}

/** A moment of talking, when nothing tells how long the voice is. */
const TALK = 1.5;
/** A face that changes closes its eyes for this long, and a blink takes this long. */
const CHANGE = 0.3, BLINK = 0.17;
/** After its last word his voice may still be heard this long. */
const WORD_TAIL = 0.42;

/** Points on each liquid outline around him. */
const BLOB = 10;

/** A closed, smooth, uneven outline around (cx, cy): each point's radius is `r` plus slow sines out of step with each other,
 *  `wobble` deep, and the points are joined as a Catmull-Rom curve drawn with cubic Béziers, so it has no corners. */
export function blob(cx: number, cy: number, r: number, wobble: number, t: number, seed: number): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < BLOB; i++) {
    const a = (i / BLOB) * Math.PI * 2;
    const k = i + seed * 3.7;
    const w = 0.5 * Math.sin(2 * a + 0.9 * t + seed * 1.9)
      + 0.3 * Math.sin(3 * a - 1.3 * t + seed * 4.1)
      + 0.2 * Math.sin((0.6 + 0.17 * (k % 5)) * t * 1.7 + k * 2.3);
    const ri = r + wobble * w;
    pts.push([cx + ri * Math.cos(a), cy + ri * Math.sin(a)]);
  }
  const at = (i: number) => pts[(i + BLOB) % BLOB];
  let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 0; i < BLOB; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${n(p1[0] + (p2[0] - p0[0]) / 6)} ${n(p1[1] + (p2[1] - p0[1]) / 6)} ${n(p2[0] - (p3[0] - p1[0]) / 6)} ${n(p2[1] - (p3[1] - p1[1]) / 6)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return d + "Z";
}

export function animate(parts: Parts, shape: BodyShape, first: Face, side: "right" | "left"): Alive {
  const round = shape === "glance";
  const { apart, voice: [vx, vy, R] } = BODIES[shape];
  /** Where the tip is from the face, on the screen. */
  let toTip = side === "right" ? -1 : 1;
  // Glance's face is drawn mirrored on the left, so his own left and right are the screen's the other way round.
  let mirror = round && side === "left" ? -1 : 1;

  const pose = Object.fromEntries(POSE_KEYS.map((k) => [k, new Glide(POSES[first][k], k === "lean" ? 8 : 15)])) as Record<(typeof POSE_KEYS)[number], Glide>;
  const mouth = POSES[first].mouth.map((v) => new Glide(v, 15));
  const eyes = Object.fromEntries(ROUND_KEYS.map((k) => [k, new Glide(ROUND[first][k], 15)])) as Record<(typeof ROUND_KEYS)[number], Glide>;
  const gazeX = new Glide(0, 13), gazeY = new Glide(0, 13), jaw = new Glide(0, 38);
  const mood = { smile: new Glide(0, 6), lift: new Glide(0, 11), doubt: new Glide(0, 6), tilt: new Glide(0, 6) };
  const presence = new Glide(0, 9);
  const all = [...Object.values(pose), ...mouth, ...(round ? Object.values(eyes) : []), gazeX, gazeY, jaw, ...Object.values(mood), presence];

  let face = first;
  let eye = EYES[first], eyeWant = eye, smiling = first === "pleased", smilingWant = smiling;
  let lids = { from: -9, takes: BLINK };
  let nextBlink = between(1.2, 3.5), nextLook = between(1.5, 3), t = 0, last = 0, skipped = false, paused = false, stopped = false;
  // The moods that come and go.
  let nextSpell = between(2.5, 5), spellEnd = -9, nods: number[] = [], spellEyes = false;
  // His voice.
  let voiceOn: boolean | undefined, getLevel: (() => number | undefined) | undefined;
  let burstUntil = -9, wordUntil = -9, pageWords = -9, nextBeat = 0, wasTalking = false, raw = 0, env = 0, flow = 0;
  let syl = { from: -9, len: 0.15, peak: 0 };
  let voiceShown = false;

  const lookAt = (x: number, y: number, hold: number) => { gazeX.to = x; gazeY.to = y; nextLook = t + hold; };
  const blink = (takes = CHANGE) => { lids = { from: t, takes }; nextBlink = t + between(2, 5); };
  const talking = () => face !== "thinking" && (voiceOn === true || t < wordUntil || (voiceOn === undefined && t < burstUntil));

  /** A syllable: the mouth opens and closes once. A stressed one opens wide. */
  const syllable = (stressed: boolean) => {
    const r = Math.random();
    syl = { from: t, len: between(0.11, 0.2), peak: stressed ? between(0.8, 1) : r < 0.12 ? between(0.1, 0.25) : between(0.45, 0.9) };
  };
  /** A word starts: a stressed syllable, and now and then the brows and the head go with it. */
  const beat = () => {
    syllable(true);
    // While the page tells the words, a long word gets more syllables but no made-up word in the middle.
    nextBeat = t + (t - pageWords < 1 ? 0.8 : between(0.26, 0.46));
    pose.lean.v += between(6, 14) * (Math.random() < 0.7 ? 1 : -1);
    if (Math.random() < 0.3) mood.lift.v += 8;
  };

  const startSpell = () => {
    const spell = pick(SPELLS[face]);
    const m = { ...NO_MOOD, ...spell.mood };
    mood.smile.to = m.smile; mood.lift.to = m.lift; mood.doubt.to = m.doubt; mood.tilt.to = m.tilt;
    spellEyes = spell.eyes === "smiling" && face !== "thinking" && face !== "pleased";
    if (spellEyes) { eyeWant = SMILING; smilingWant = true; blink(); }
    if (spell.look === "up") lookAt(-toTip * between(0.6, 1.4), between(-1.6, -0.9), spell.holds[1]);
    if (spell.look === "tip") lookAt(toTip * between(0.9, 1.4), between(-1.2, -0.4), spell.holds[1]);
    nods = spell.nod ? [t, t + 0.55] : [];
    spellEnd = t + between(...spell.holds);
  };
  const endSpell = () => {
    mood.smile.to = 0; mood.lift.to = 0; mood.doubt.to = 0; mood.tilt.to = 0;
    if (spellEyes) { eyeWant = EYES[face]; smilingWant = face === "pleased"; blink(); spellEyes = false; }
    spellEnd = -9;
    nextSpell = t + between(5, 10);
  };

  const frame = (now: number) => {
    if (paused || stopped) return;
    // Nothing quick is going on: every second frame is enough for breathing and the slow moods.
    const busy = wasTalking || presence.at > 0.003 || t - lids.from < 0.9 || t > nextBlink || nods.length > 0;
    if (!busy && !skipped) { skipped = true; return; }
    skipped = false;
    const passed = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    t += passed;

    /* blinks, looks and moods */
    if (t > nextBlink) { lids = { from: t, takes: BLINK }; nextBlink = t + (Math.random() < 0.15 ? 0.32 : between(2.4, 6.5)); }
    const isTalking = talking();
    if (t > nextLook) {
      // Someone who thinks looks up and away, and wanders there. Otherwise it rests on you, or on what the tip is on.
      if (face === "thinking") lookAt(between(1.2, 2.6) * (Math.random() < 0.3 ? -1 : 1), between(-1.6, -0.6), between(0.9, 2));
      else lookAt(...(Math.random() < 0.5 ? [0, 0] as const : [toTip * between(0.7, 1.4), between(-1.2, -0.4)] as const), between(1.8, 4.5));
    }
    // Talking is lively enough: the moods wait until he's done.
    if (spellEnd < 0 && !isTalking && t > nextSpell) startSpell();
    else if (spellEnd > 0 && t > spellEnd) endSpell();
    while (nods.length && t >= nods[0]) { nods.shift(); pose.lean.v += 42; }

    const shut = (t - lids.from) / lids.takes;
    const open = shut >= 1 ? 1 : 1 - 0.96 * (shut < 0.4 ? smooth(shut / 0.4) : 1 - smooth((shut - 0.55) / 0.45));
    // New eyes come while they are closed.
    if (shut >= 0.45) { eye = eyeWant; smiling = smilingWant; }

    /* his voice */
    if (isTalking && !wasTalking) { lookAt(-toTip * 0.9, 1.1, 0.8); beat(); }
    if (isTalking) {
      // Without words from the page, the words are his own.
      if (t > nextBeat) beat();
      else if (t - syl.from > syl.len) syllable(false);
      const level = getLevel?.();
      raw = level !== undefined ? clamp01(level) : syl.peak * Math.sin(Math.PI * clamp01((t - syl.from) / syl.len));
      if (voiceOn === undefined && t < burstUntil && t >= wordUntil) raw *= smooth((burstUntil - t) / 0.3);
    } else raw = 0;
    // Freefall's envelope: it rises in 40 ms and falls in 180 ms.
    env += (raw - env) * (1 - Math.exp(-passed / (raw > env ? 0.04 : 0.18)));
    // The liquid around him moves faster when he's louder.
    flow += passed * (0.7 + 1.8 * env);
    presence.to = isTalking ? 1 : 0;
    jaw.to = raw * 5.2;
    wasTalking = isTalking;

    // Short steps keep the glides steady after a slow frame.
    const steps = Math.max(1, Math.ceil(passed / 0.012));
    for (let i = 0; i < steps; i++) for (const g of all) g.step(passed / steps);

    const m: Mood = { smile: mood.smile.at, lift: mood.lift.at, doubt: mood.doubt.at, tilt: mood.tilt.at };
    const lean = pose.lean.at + 0.9 * Math.sin(t * 1.15) + 0.4 * Math.sin(t * 0.47);
    const breath = 1 + 0.016 * Math.sin(t * 1.5) + 0.018 * env * presence.at;

    if (round) {
      const at = Object.fromEntries(ROUND_KEYS.map((k) => [k, eyes[k].at])) as unknown as Round;
      const a = drawRound({ ...at, smiling, open, gazeX: mirror * ROUND_GAZE * gazeX.at, gazeY: ROUND_GAZE * gazeY.at, lean, breath }, m);
      parts.turn.setAttribute("transform", a.turn);
      for (const p of parts.pupils) { p.setAttribute("cx", a.pupil.cx); p.setAttribute("cy", a.pupil.cy); p.setAttribute("r", a.pupil.r); p.setAttribute("opacity", a.pupil.opacity); }
      for (const p of parts.arches) p.setAttribute("opacity", a.arch);
      parts.lids.forEach((l, i) => l.setAttribute("height", a.lids[i]));
      parts.lids[1]?.setAttribute("transform", a.tilt);
      for (const l of parts.lows) l.setAttribute("y", a.low);
    } else {
      const at = Object.fromEntries(POSE_KEYS.map((k) => [k, pose[k].at])) as unknown as Pose;
      const a = drawLines({ ...withMood({ ...at, lean, mouth: mouth.map((g) => g.at) }, m), eye, open, jaw: Math.max(0, jaw.at), gazeX: gazeX.at, gazeY: gazeY.at, breath }, apart);
      parts.turn.setAttribute("transform", a.turn);
      parts.look?.setAttribute("transform", a.look);
      a.eyes.forEach((e, i) => { parts.eyes[i].setAttribute("d", e.d); parts.eyes[i].setAttribute("stroke-width", e.width); });
      a.brows.forEach((b, i) => { parts.brows[i].setAttribute("d", b.d); parts.brows[i].setAttribute("opacity", b.opacity); });
      parts.mouth?.setAttribute("d", a.mouth);
    }

    /* the voice around him: Freefall's glow and two soft liquid outlines that swell with it, and nothing else (user, Dec 20:
       "ripple is ugly [...] You can have a smoother, irregular-shaped ripple. That could be fine, but this circle ripple is
       just so lacking in taste") */
    const p = presence.at;
    const show = p > 0.003;
    if (show !== voiceShown) { parts.voice.setAttribute("display", show ? "inline" : "none"); voiceShown = show; }
    if (show) {
      // Freefall's sizes: the shapes start at 1.22 times the round part, the inner one grows by 0.9 of that with the voice and
      // the outer one starts at 1.3 and grows by 1.3. Its opacities too: 0.55 and 0.22. Louder is bigger and more uneven.
      const ring = 1.22 * R;
      parts.glow.setAttribute("r", n(R * (1.15 + 0.35 * env)));
      parts.glow.setAttribute("opacity", n(p * (0.35 + 0.4 * env)));
      parts.rings[0]?.setAttribute("d", blob(vx, vy, ring * (1 + 0.9 * env), R * (0.1 + 0.15 * env), flow, 0));
      parts.rings[0]?.setAttribute("opacity", n(p * 0.55));
      parts.rings[1]?.setAttribute("d", blob(vx, vy, ring * (1.3 + 1.3 * env), R * (0.14 + 0.24 * env), flow * 0.8, 1));
      parts.rings[1]?.setAttribute("opacity", n(p * 0.22));
    }
  };
  join(frame);

  return {
    show(next) {
      if (next === face) return;
      face = next;
      for (const k of POSE_KEYS) pose[k].to = POSES[next][k];
      mouth.forEach((g, i) => { g.to = POSES[next].mouth[i]; });
      for (const k of ROUND_KEYS) eyes[k].to = ROUND[next][k];
      if (spellEnd > 0) endSpell();
      eyeWant = EYES[next];
      smilingWant = next === "pleased";
      blink();
      if (next === "thinking") lookAt(2.2, -1.2, 1.2);
    },
    side(next) {
      toTip = next === "right" ? -1 : 1;
      mirror = round && next === "left" ? -1 : 1;
    },
    say() {
      if (voiceOn !== undefined) return;
      burstUntil = t + TALK;
      if (wasTalking) beat();
    },
    voice(on) { voiceOn = on; },
    word() { wordUntil = t + WORD_TAIL; pageWords = t; if (wasTalking) beat(); },
    level(get) { getLevel = get; },
    pause(off) {
      if (off === paused) return;
      paused = off;
      last = 0;
      if (off) running.delete(frame);
      else if (!stopped) join(frame);
    },
    stop() { stopped = true; running.delete(frame); },
  };
}
