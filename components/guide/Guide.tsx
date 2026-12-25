"use client";
// The companion on the stage: a cursor that moves over the slide, its marks, and a bubble with everything there is to read,
// to choose and to type. Where it stands comes from lib/lesson/loop.ts, where it fits from place.ts.
import { Fragment, useCallback, useLayoutEffect, useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { Markdown } from "@/components/deck/Markdown";
import { fitCanvas, onStage, type Rect, type Size } from "@/components/deck/place";
import { OutputIcon } from "@/components/deck/OutputIcon";
import { isWorking } from "@/components/deck/PlanStatus";
import { cx, Icon, Question } from "@/components/deck/ui";
import { copy } from "@/lib/copy";
import { isGame } from "@/lib/formats";
import { hasStarted, noteStarted, useSpeech, type Speech } from "@/lib/client/speech";
import type { Talk } from "@/lib/client/talk";
import { useStore, WHOLE_SLIDE, type Exchange, type News, type NewsLine, type Pager, type SessionStore } from "@/lib/client/session-store";
import { aimOf, askedBefore, canAskAgain, currentStep, findTarget, goesBack, hasExplained, isAsking, isCountingDown, isLocal, isTalking, lineKey, lineNow, playClock, replyTo, slideEnd, voiceNow, standing, stepsAt, streamOf, trackOf, upcoming, type Aim, type LoopState } from "@/lib/lesson/loop";
import { sentenceStart, tokensOf } from "@/lib/lesson/timing";
import { shownIn } from "@/lib/tour/steps";
import { useTour } from "@/lib/tour/store";
import type { BBox, Face, FrameSelection, FrameTarget, Preset, TreeNode } from "@/lib/types";
import { Act } from "./Act";
import { Arrows, AroundButtons, AroundStrip, useNear, useNoHover } from "./Around";
import type { AroundContext } from "./around";
import { AskBox } from "./AskBox";
import { Caption, Countdown } from "./Caption";
import { useCarry } from "./carry";
import { CourseEnd } from "./CourseEnd";
import { useDoing } from "./doing";
import { endOf } from "./end";
import "./guide.css";
import { Dots, useHeard, useProblem, useTalk, You } from "./Listening";
import { Marks, marksOf, placeOf, type Mark } from "./Marks";
import { Mascot, tipOf } from "./Mascot";
import { around, growBubble, mascotSize, overlap, placeGuide, placeLabels, thingAt, traceOf, type GuidePlace, type Point } from "./place";
import { pagesOf, sentencesOf } from "./pages";
import { StepView, Way } from "./StepView";
import { Trail, type TrailMark } from "./Trail";
import { ACT_LOOK, ACTION, textButton, words, wordsFor } from "./words";

/** Long enough to read and decide. After that only the dot on the chat button stays, and the same words are in the chat. */
const newsMs = (items: number) => 8000 + 4000 * items;
const MOVE_MS = 400;
const TRACE_MS = { there: 350, along: 650 };
const NOWHERE: Aim = { move: "none", at: null, to: null };
const NO_MARKS: Mark[] = [];
/** The box with its chips in two columns, and the most the bubble is wide. */
const BOX_WIDTH = 436;
/** The bubble's own size never changes while it's being read: this many lines of words, and room for buttons and the way on. */
const LINES = 5;
const GLIDE = "left 400ms cubic-bezier(0.3, 0, 0.2, 1), top 400ms cubic-bezier(0.3, 0, 0.2, 1)";
/** From one line to the most it shows: the text field in AskBox, and about the same for spoken words. */
const BOX_GROWS = 108;

interface Props {
  store: SessionStore;
  stage: Size;
  node: TreeNode;
  nodes: TreeNode[];
  talk: Exchange[];
  voice: Talk;
  /** His voice in Play, and the button that pauses him or lets him go on. */
  speech: Speech;
  onPlay: () => void;
  /** What has happened that the student should hear about. */
  lines: NewsLine[];
  /** A card of the student's lies over the slide. The companion stays where it is and says nothing. */
  covered: boolean;
  /** They're drawing. It only comes when the question box does, and leaves the pointer to the pen. */
  drawing: boolean;
  /** Where the keyboard goes when the question box closes. */
  home: RefObject<HTMLElement | null>;
  onNews: (news: News) => void;
  /** Opens the question box for the whole slide, or closes it. */
  onBox: () => void;
  onAsk: (preset: Preset | null, question: string | null) => void;
  /** It's being carried over something. null: over nothing, or not any more. */
  onOver: (bbox: BBox | null) => void;
}

/** What it points at, and how. On a right tap that is the thing they found. */
function aimNow(loop: LoopState): Aim {
  const step = currentStep(loop);
  if (!step) return NOWHERE;
  const targets = loop.targets[loop.nodeId!];
  const told = loop.told[loop.nodeId!];
  const found = loop.reply === "right" && step.check && targets && findTarget(step, step.check.n, targets, told);
  return found ? { move: "ring", at: found, to: null } : aimOf(step, targets, told);
}
/** What the student pointed at themselves. It stands beside that, and their own mark shows what it is. */
const aimAt = (bbox: BBox): Aim => ({ move: "point", at: { n: -1, kind: "box", text: "", bbox }, to: null });

export function Guide({ store, stage, node, nodes, talk, voice, speech, onPlay, lines, covered, drawing, home, onNews, onBox, onAsk, onOver }: Props) {
  // A panel opened over the stage moves him and his bubble out from under it (openPanels).
  const panelsOpen = useStore(store, (s) => `${s.settingsOpen} ${s.treeOpen}`);
  const loop = useStore(store, (s) => s.loop);
  const popover = useStore(store, (s) => s.popover);
  const draft = useStore(store, (s) => s.draft.popover);
  const off = useStore(store, (s) => s.prefs.off);
  const print = useStore(store, (s) => s.prints[node.id]);
  const now = standing(loop, { nodes, now: 0 });
  const track = trackOf(loop, { nodes, now: 0 });
  const step = now === "noSlide" ? null : currentStep(loop);
  const stream = step && streamOf(loop, node.id, step.id);
  // Once they play, the cards need the room. It comes back when the game is over, or with the next step.
  const isToPlay = isGame(node.template) && !loop.finished.includes(node.id);
  const isPlaying = isToPlay && loop.handsOn;
  const isQuiet = now === "noSlide" || isPlaying;
  const [listed, setListed] = useState<{ nodeId: string; targets: FrameTarget[] } | null>(null);
  const targets = loop.targets[node.id] ?? (listed?.nodeId === node.id ? listed.targets : undefined);

  /* the question they're asking, or have just asked */

  const spot = popover?.selection;
  // It's working on a question, and the student is still where they asked it. Once they go on, so does it.
  const [asked, setAsked] = useState<{ at: string | null } | null>(null);
  if (loop.asking !== !!asked) setAsked(loop.asking ? { at: step?.id ?? null } : null);
  const flight = loop.asking ? talk.findLast((x) => x.nodeId === node.id && isWorking(x)) : undefined;
  const spotAsked = asked && asked.at === (step?.id ?? null) ? flight?.ask.selection : undefined;
  const at = spot ?? spotAsked;
  // What it's answering stays in view, in a box of its own, from the moment they ask until Resume or their next question.
  const answering = stream?.aside ? talk.find((x) => x.run?.eventId === stream.aside!.eventId || x.key === stream.aside!.eventId) : undefined;
  // Over a thing they've just pointed at there's only their new question, and not the one before it.
  const question = spot?.bbox ? undefined : flight ?? answering;

  /* what it says */

  // Over a thing of their own there's only the question about it.
  // While he looks whether questions from earlier are due, he doesn't say yet how they'll go on.
  const isLooking = !step && loop.recall?.phase === "asking" && loop.recall.why === "back";
  const due = !step && loop.recall?.phase === "offered" ? loop.recall.lesson.steps.length : 0;
  const info = useStore(store, (s) => s.info)!;
  const end = loop.ended && !isLooking ? endOf(info.units, nodes, loop.places) : null;
  const says = covered || isQuiet || at?.bbox ? null : end ? (end.unit === null ? copy.deck.endOfCourse : words.courseEnd.unit(end.unit, end.open.length > 0)) : step ? step.say
    : due ? words.welcomeBack(due) : loop.resumes && !isLooking ? words.resume(hasExplained(loop)) : null;
  const from = askedBefore(loop), went = slideEnd(loop);
  const note = from ? words.fromSlide(from.order, from.title) : went && words.slideEnd(went);
  const reply = says ? replyTo(loop) : null;
  // The step says that this slide is being made, and has the button that opens it.
  const making = says && step?.act?.type === "make" ? step.act.nodeId : null;
  const news = lines.flatMap((l) => l.items.map((n) => n.id)).join();

  const doing = useDoing(store, nodes, talk, voice);
  const listening = useTalk(voice, (s) => s.on);
  const heard = useTalk(voice, (s) => s.words !== "");
  const onProblemRead = useProblem(voice);
  // Heard words stay in view between letting go of the key and the question being sent, so they don't blink out.
  const hasYou = listening || heard || !!onProblemRead || !!question;

  // It waits: the buttons that come up around it are simply there.
  const noHover = useNoHover();
  const isWaiting = !covered && !spot && !says && !isQuiet && !isLooking && (now === "waiting" || now === "noLesson");
  const bar = !covered && !spot && !isQuiet && (isWaiting || noHover);
  const hasBubble = !!says || !!spot || bar || lines.length > 0 || hasYou;

  const face: Face = doing === "thinking" || (doing === "making" && !says) ? "thinking"
    : listening && (heard || !says) ? "curious"
    : reply ? (loop.reply === "right" ? "pleased" : "puzzled") : (says && step?.face) || "attentive";

  const hold = useQuiet(news, lines.reduce((n, l) => n + l.items.length, 0), () => store.dispatch({ type: "hush" }));

  /* where it goes */

  const root = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const resume = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<{ about: string; stage: Size; at: GuidePlace; labels: Rect[]; glide?: boolean } | null>(null);
  const placed = useRef(place);
  const [x0, y0, x1, y1] = at?.bbox ?? [];
  const drawn = useMemo(() => (says && step ? marksOf(step, loop.targets[node.id], loop.told[node.id]) : NO_MARKS), [says, step, loop.targets, loop.told, node.id]);
  const aim = useMemo(() => (x0 !== undefined ? aimAt([x0, y0!, x1!, y1!]) : isQuiet ? NOWHERE : aimNow(loop)), [loop, isQuiet, x0, y0, x1, y1]);
  /** Where everything on the slide is, on the stage. */
  const others = useMemo(() => (targets ?? []).map((t) => onStage(t.bbox, fitCanvas(stage))), [targets, stage]);
  const marks = useMemo((): Mark[] => {
    const own = aim.at && !drawn.some((m) => m.at!.n === aim.at!.n) ? [aim] : [];
    return drawn.length ? [...own, ...drawn] : own;
  }, [aim, drawn]);
  // Something new in the bubble, or one more line in a drawing, is still about the same thing.
  const about = `${node.id} ${at?.kind === "drawing" ? "drawing" : at?.bbox ? String(at.bbox) : `${step?.id} ${aim.at?.n}`}`;
  const sentence = `${node.id} ${step?.id} ${loop.reply} ${says !== null}`;
  const slide = fitCanvas(stage);
  // One width for everything, wider only for the box with its chips. Its height doesn't change from step to step either.
  const fontSize = Math.max(15, Math.min(20, slide.w * 0.0132));
  const width = Math.min(stage.w - 16, spot ? BOX_WIDTH : Math.round(Math.max(340, Math.min(BOX_WIDTH, slide.w * 0.3))));
  const height = Math.round(fontSize * 1.45 * LINES + 100);
  // It has asked for their own words. The box stays until they've answered or gone on.
  const isReply = !!says && step?.act?.type === "reply" && !spot && !loop.asking;
  const isTyping = !!spot || isReply || heard;
  const isAsked = !!question && !!says;
  useLayoutEffect(() => {
    const el = bubble.current;
    const card = covered && el?.parentElement?.parentElement?.querySelector<HTMLElement>("[data-card]");
    // It measures the page, so it can't be left to React when it runs.
    // more: only what's in the bubble has changed.
    const put = (more: boolean) => {
      const was = placed.current;
      const beside = resume.current && { w: Math.ceil(resume.current.offsetWidth), h: resume.current.offsetHeight };
      const over: Rect | null = card ? { x: card.offsetLeft, y: card.offsetTop, w: card.offsetWidth, h: card.offsetHeight } : null;
      const keep = was?.about === about && !over ? was.at : null;
      // What's drawn comes first, with its words. The companion and its bubble keep off all of it.
      const words = [...root.current!.querySelectorAll<HTMLElement>("[data-label]")].map((e) => ({ w: e.offsetWidth, h: e.offsetHeight }));
      const things = drawn.map((m) => (m.move === "trace" ? placeOf(m, stage) : around(placeOf(m, stage), fitCanvas(stage), stage, others)));
      const wanted = drawn.flatMap((m, i) => (m.text ? [things[i]] : [])).slice(0, words.length).map((at, i) => ({ at, size: words[i] }));
      let labels = placeLabels(wanted, things, stage, print);
      const elsewhere = things.filter((_, i) => drawn[i].at!.n !== aim.at?.n);
      // Something more in the bubble, their own words, or their question above what he says: the bubble stays where it is, as wide
      // as it was, and only gets higher or lower. Unless it was too narrow for more.
      const kept = (more || isTyping || isAsked) && was?.stage === stage && !!keep?.beside === !!beside ? keep?.bubble : null;
      const shape = el && sizeOf(el, width, stage);
      // From the step before, too: the next place is near the last one, so it glides a little instead of jumping across.
      const from = keep ?? (was?.stage === stage ? was.at : null);
      // Grown where it was, it may not reach over what he's talking about. Then it finds a new place.
      const talked = [aim.at, aim.to].flatMap((t) => (t ? [onStage(t.bbox, fitCanvas(stage))] : [])).concat(things.filter((r) => r.w > 0));
      const grown = kept && shape && kept.w === shape.w ? growBubble(keep!, shape.h, stage) : null;
      const panels = openPanels(home.current), view = viewOf(home.current);
      const game = isToPlay ? (targets ?? []).filter((t) => IN_A_GAME.includes(t.kind)).map((t) => onStage(t.bbox, fitCanvas(stage))) : [];
      const at = (grown && ![...talked, ...panels].some((r) => overlap(grown.bubble!, r) > 0) && grown)
        || placeGuide({ stage, ...aim, drawn: { things: elsewhere, words: labels }, targets: targets ?? [], print, bubble: shape ? [shape] : [], beside, card: over, was: from, room: isTyping ? BOX_GROWS : 0, panels, game, view });
      // Where many things are marked, he may find no place that hides none of the words. Then they make room for him.
      const his = [at.body, at.beside, at.bubble].filter((r) => r !== null);
      if (labels.some((l) => his.some((r) => overlap(l, r) > 0))) labels = placeLabels(wanted, things, stage, print, his);
      if (was && keep && JSON.stringify([at, labels]) === JSON.stringify([was.at, was.labels])) return;
      placed.current = { about, stage, at, labels, glide: !!was && was.about !== about && was.stage === stage };
      setPlace(placed.current);
    };
    // Straight away, and again when something is added to the bubble. Always before the page is painted.
    put(false);
    if (!el) return;
    const observer = new ResizeObserver(() => put(true));
    observer.observe(el);
    if (card) observer.observe(card);
    return () => observer.disconnect();
  }, [stage, about, aim, drawn, targets, others, print, hasBubble, covered, width, heard, isTyping, isAsked, isToPlay, track.canResume, panelsOpen, home]);

  /* a step longer than the bubble: pages, cut where its sentences end */

  const card = useRef<HTMLDivElement>(null);
  const region = useRef<HTMLDivElement>(null);
  const parts = useMemo(() => (says ? sentencesOf(says) : []), [says]);
  // On a phone he waits under the slide while they play, and also before that where a full game leaves no free place (deck.css).
  const isUnder = isPlaying || !!place?.at.onGame;
  const pageKey = `${node.id} ${step?.id} ${says} ${width} ${height} ${isUnder}`;
  const [paging, setPaging] = useState<{ key: string; ends: number[]; at: number } | null>(null);
  const pages = paging?.key === pageKey ? paging : { key: pageKey, ends: [] as number[], at: 0 };
  const pageFrom = pages.at ? pages.ends[pages.at - 1] : 0;
  const pageTo = pages.ends[pages.at] ?? parts.length;
  const page = says && pages.ends.length > 1 ? says.slice(parts[pageFrom][0], parts[pageTo - 1][1]).trim() : says;
  const morePages = pages.at < pages.ends.length - 1;
  /* in Play: his words as he says them, and the pages turn with his voice */
  const sayKey = step && loop.play && !stream?.aside?.help ? lineKey({ nodeId: node.id, stepId: step.id, part: "say" }) : null;
  const sayVoiced = sayKey ? loop.voiced[sayKey] : undefined;
  // The first word of each page, counted in the whole step.
  const pageWords = useMemo(() => (says ? pages.ends.map((_, i) => (i ? tokensOf(says.slice(0, parts[pages.ends[i - 1]][0])).length : 0)) : []), [says, parts, pages.ends]);
  // Only while he's saying it: when he's stopped, the pages are theirs to turn.
  const wanted = voiceNow(loop);
  const following = !!sayKey && !!wanted && lineKey(wanted.line) === sayKey;
  const spokenWord = useSpeech(speech, (v) => (following && v.key === sayKey ? v.word : null));
  // In Play he talks exactly while his voice sounds, and each word is a beat (components/guide/alive.ts).
  const voiceOn = useSpeech(speech, (v) => v.speaking);
  const voiceWord = useSpeech(speech, (v) => v.word);
  // How loud he is, read every frame: his mouth and the rings follow the real recording.
  const voiceLevel = useCallback(() => speech.level?.(), [speech]);
  const pageOf = (word: number) => Math.max(0, pageWords.findLastIndex((first) => first <= word));
  // Where he goes on after a cut is the start of its sentence, so that page shows while he waits and while he starts again.
  const followed = spokenWord === null ? null : Math.max(spokenWord, typeof sayVoiced === "number" && says ? sentenceStart(says, sayVoiced) : 0);
  const voicePage = followed === null || !says || pages.ends.length < 2 ? null : Math.min(pageOf(followed), pages.ends.length - 1);
  if (voicePage !== null && voicePage !== pages.at && paging?.key === pageKey) setPaging({ ...pages, at: voicePage });
  useLayoutEffect(() => {
    const box = card.current, el = region.current;
    if (!box || !el || !says || paging?.key === pageKey) return;
    setPaging({ key: pageKey, ends: parts.length > 1 ? pagesOf(box, el, says, parts, height) : [parts.length], at: 0 });
  }, [pageKey, paging?.key, says, parts, height]);
  // Every way of going on or back turns the page first: the arrows, the keys, a click on the words, and their voice.
  const turn = useRef<Pager>({ next: () => false, back: () => false });
  useLayoutEffect(() => {
    // In Play he goes on from the start of the page they turned to.
    const seek = (at: number) => { if (sayKey) store.teach({ type: "voiced", key: sayKey, word: pageWords[at] ?? 0 }); };
    turn.current = {
      next: () => { if (!morePages) return false; setPaging({ ...pages, at: pages.at + 1 }); seek(pages.at + 1); return true; },
      back: () => { if (!pages.at) return false; setPaging({ ...pages, at: pages.at - 1 }); seek(pages.at - 1); return true; },
    };
  });
  useEffect(() => {
    store.setPager({ next: () => turn.current.next(), back: () => turn.current.back() });
    return () => store.setPager(null);
  }, [store]);

  /* carrying it */

  const size = mascotSize(stage);
  const overNow = useRef<FrameTarget | null>(null);
  const { carried, handlers: carry, isClick } = useCarry({
    stage: root, tip: place && tipOf(place.at.side), disabled: drawing,
    onLift: () => {
      // The lesson doesn't go on by itself meanwhile. With teaching off nobody has asked the slide yet what is on it.
      store.teach({ type: "touched", onSlide: false });
      if (!targets) void store.frame(node.id)?.targets().then((found) => { if (found) setListed({ nodeId: node.id, targets: found }); });
    },
    onMove: (tip) => {
      const thing = now === "noSlide" ? null : thingAt(tip, targets ?? [], stage);
      if (thing?.n === overNow.current?.n) return;
      overNow.current = thing;
      onOver(thing && thing.bbox);
    },
    onDrop: (tip) => {
      const thing = tip && overNow.current;
      overNow.current = null;
      onOver(null);
      if (thing) store.drop(selectionOf(thing));
    },
  });
  const cursor = useCursor(place, carried, aim, stage, size);
  const heardLevel = useHeard(voice);
  const { near, handlers: nearHandlers } = useNear(!!spot || drawing || !!carried);

  /* what can be done */

  const { teaching } = loop;
  const goOn = () => (loop.resumes ? store.dispatch({ type: "goto", nodeId: node.id, teach: true }) : store.teach({ type: "next" }));
  const goBack = () => store.teach({ type: "back" });
  const open = (nodeId: string) => store.dispatch({ type: "goto", nodeId, teach: true });
  const context: AroundContext = {
    openBox: onBox, voice,
    say: (what) => store.ask({ nodeId: node.id, selection: WHOLE_SLIDE, preset: null, question: null, source: "option", ...what }),
  };
  const act = says ? step?.act : undefined;
  const asksTap = !!says && isAsking(loop);
  // A click on the words goes on. Where there's something to pick, a click beside it would skip the question.
  const isPlain = !!says && !spot && !loop.ended && !asksTap && act?.type !== "offer" && act?.type !== "reply" && (act?.type !== "choose" || loop.reply === "right");
  const onBubble = (e: MouseEvent<HTMLElement>) => {
    // One on a button has its own meaning, and words being selected aren't a click.
    if (!isPlain || (e.target as Element).closest("button, a, [data-you], [role=group] [role=group]") || !getSelection()?.isCollapsed) return;
    goOn();
  };
  const steps = stream ? stepsAt(loop, node.id).filter((x) => stream.steps.includes(x)) : [];
  const replyLine = loop.play && reply ? lineNow(loop) : null;
  const playing = !!step && isTalking(loop, nodes);
  // Until they have started him once, a word beside the play button says that it's theirs to press. The tour says it in its own card.
  const [knowsPlay, setKnowsPlay] = useState(hasStarted);
  if (playing && !knowsPlay) setKnowsPlay(true);
  useEffect(() => { if (playing) noteStarted(); }, [playing]);
  const inTour = shownIn(useTour(), "deck", info.id);
  const startsWith = !knowsPlay && !playing && !inTour && !isLocal(stream?.id ?? "") ? copy.play.start : null;
  const countdown = loop.play && isCountingDown(loop, nodes) ? playClock(loop, nodes) : null;
  // An answer that is over has no way forward. What's left is the way back to the lesson.
  const canNext = morePages || (!loop.ended && (!stream?.aside || goesBack(loop) || (track.more && !!upcoming(loop))));
  const isWriting = !!stream?.aside && stream.status === "writing" && !upcoming(loop);

  const openNotes = () => store.dispatch({ type: "panel", panel: "settings", open: true });

  /* what stays on the slide while it answers */

  const askedAt = question && !spot && !carried ? question.ask.selection.bbox : null;
  const trail: TrailMark[] = [];
  // Every step of the answer so far leaves its number on what it was about, so the slide shows where the answer has been.
  if (stream?.aside && step && targets && !spot && !carried) {
    steps.slice(0, steps.indexOf(step) + 1).forEach((x, i) => {
      const thing = aimOf(x, targets, loop.told[node.id]).at;
      if (!thing) return;
      const mark = trail.find((m) => String(m.bbox) === String(thing.bbox));
      if (mark) mark.numbers.push(i + 1);
      else trail.push({ bbox: thing.bbox, numbers: [i + 1], isNow: false });
      if (x === step) (mark ?? trail.at(-1)!).isNow = true;
    });
  }
  const box = cx("rounded-card border-2 bg-card text-ink shadow-card", !carried && "pointer-events-auto");

  const tip = tipOf(place?.at.side);
  const body = carried ? { x: carried.x - tip.x * size, y: carried.y - tip.y * size } : place?.at.body;
  const strip = near && !bar && now !== "noSlide";

  return (
    <div ref={root} data-aside={track.aside || undefined} data-under={(isUnder && !carried) || undefined} className="guide pointer-events-none absolute inset-0 z-20">
      {says && !carried && <Marks key={sentence} marks={marks} stage={stage} labels={place?.about === about ? place.labels : []} others={others} fontSize={fontSize} />}
      {/* Over the slide while it's carried, so that nothing in there reacts. */}
      {carried && <div className="pointer-events-auto absolute inset-0 cursor-grabbing" />}
      {place && body && (
        <div ref={cursor} className="absolute left-0 top-0 z-10" style={{ transform: `translate(${body.x}px, ${body.y}px)` }} {...nearHandlers}>
          {/* A click or a drag leaves the keyboard where it is. Otherwise he'd have a ring around him after every question. */}
          <button type="button" data-guide={now} {...carry} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (isClick()) onBox(); }} aria-label={words.handle} title={carried ? undefined : words.handle}
            className={cx("relative block touch-none rounded-full", !drawing && "pointer-events-auto", carried ? "cursor-grabbing" : "cursor-pointer")}>
            <Mascot face={carried ? "curious" : face} speaking={!!says} sentence={sentence} side={place.at.side} size={size} talking={loop.play ? voiceOn : undefined} word={loop.play ? voiceWord : undefined} level={loop.play ? voiceLevel : undefined} heard={heardLevel} />
          </button>
          {/* What it's busy with, where nothing else says so: the slide it's making, or that it's thinking without a bubble. */}
          {!carried && ((doing === "making" && !making) || (doing === "thinking" && !hasYou)) && (
            <span data-doing={doing} title={words.doing[doing]}
              className="pointer-events-none absolute left-1/2 top-[86%] grid h-5 min-w-7 -translate-x-1/2 place-items-center rounded-full bg-card px-1.5 shadow-card">
              {doing === "making" ? <OutputIcon kind="slide" state="pending" size={18} className="text-slide-ink animate-pulse" /> : <Dots className="" />}
            </span>
          )}
          {track.canResume && (
            <button ref={resume} type="button" data-resume onClick={() => store.teach({ type: "resume" })} title={words.resumeTitle}
              style={{ left: (place.at.beside?.x ?? 0) - place.at.body.x, top: (place.at.beside?.y ?? 0) - place.at.body.y }}
              className={cx("pointer-events-auto absolute flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border-2 border-companion bg-card px-2.5 text-sm font-semibold text-ink shadow-card hover:bg-soft", carried && "opacity-0")}>
              <Icon name="undo" size={14} />{words.resumeLesson}
            </button>
          )}
          {strip && (
            <AroundStrip place={place.at} stage={stage} origin={place.at.body}>
              {!says && teaching && <Arrows canBack={track.canBack} onBack={goBack} onNext={goOn} />}
              <AroundButtons context={context} />
            </AroundStrip>
          )}
        </div>
      )}
      <div role="status" className="sr-only">
        {says && <div key={sentence}><Markdown text={reply ?? says} streaming={false} /></div>}
        {lines.map((l) => <p key={l.items.map((n) => n.id).join()}>{wordsFor(l, { talk, nodes })}</p>)}
        {doing && doing !== "done" && <p key={doing}>{words.doing[doing]}</p>}
      </div>
      {(askedAt || trail.length > 0) && <Trail marks={trail} asked={askedAt} stage={stage} others={others} />}
      {hasBubble && (
        // Their question, his words, his news and his buttons: each in a box of its own, together in one place.
        <div ref={bubble} role="group" aria-label={copy.companion.name} data-bubble {...hold} className={cx("absolute grid content-start gap-1.5", carried && "opacity-0")}
          style={{
            left: place?.at.bubble?.x ?? 0, top: place?.at.bubble?.y ?? 0, width: place?.at.bubble?.w, opacity: place?.at.bubble ? undefined : 0, fontSize,
            transition: place?.glide ? GLIDE : undefined,
          }}>
          {hasYou && (
            <div className={cx(box, "border-line")}>
              <You talk={voice} asked={question && (question.ask.source === "drop" ? words.droppedOn : <Question ask={question.ask} className="inline! text-[length:inherit]!" />)}
                isThinking={!!flight || (!!answering && isWriting)} onProblemRead={onProblemRead} under={false} />
            </div>
          )}
          {(says || spot) && (
            <div ref={card} data-says onClick={onBubble} className={cx(box, "flex flex-col overflow-hidden border-(--color-track)", isPlain && "cursor-pointer")}
              style={{ minHeight: says && !spot ? height : undefined }}>
              {says && page !== null && (
                <Fragment key={sentence.replace(String(loop.reply), "")}>
                  <div ref={region} className="min-h-0 flex-1 overflow-hidden">
                    <StepView say={page} isLast={pageTo >= parts.length} step={step} note={note} isAsking={asksTap && !spot}
                      // What is only on this page he has to tell them at once, so it's in full ink before he has said it aloud.
                      caption={sayKey && page && !isLocal(stream?.id ?? "") ? <Caption text={page} offset={pageWords[pages.at] ?? 0} line={sayKey} voiced={sayVoiced} speech={speech} /> : undefined}
                      replyCaption={replyLine && reply ? <Caption text={reply} offset={0} line={lineKey(replyLine)} voiced={loop.voiced[lineKey(replyLine)]} speech={speech} /> : undefined}
                      reply={reply && loop.reply ? { text: reply, right: loop.reply === "right" } : null}
                      act={end ? <CourseEnd sessionId={info.id} courseId={info.courseId} nodeId={node.id} end={end} isSent={!loop.outbox.length} onOpen={open} onUnit={store.studyUnit} onAgain={canAskAgain(loop) ? () => store.teach({ type: "askAgain" }) : undefined} />
                        : due ? (
                          <div className="flex gap-1.5">
                            <button type="button" onClick={goOn} className="h-9 cursor-pointer rounded-md bg-slide px-3.5 font-semibold hover:bg-slide/70">{words.askDue}</button>
                            <button type="button" onClick={() => store.teach({ type: "skipRecall" })} className="h-9 cursor-pointer rounded-md px-3 font-medium text-ink-dim hover:bg-soft">{words.notNow}</button>
                          </div>
                        ) : loop.resumes && !step ? <button type="button" onClick={goOn} className="h-9 cursor-pointer rounded-md bg-slide px-3.5 font-semibold hover:bg-slide/70">{words.goOn(hasExplained(loop))}</button>
                        : act && !spot ? <Act act={act} nodes={nodes} picked={loop.picked} onChoose={(option) => store.teach({ type: "choose", option })} onOffer={store.pick} onOpen={open} onGo={goOn} onRetry={store.retry} onNotes={openNotes} /> : null} />
                  </div>
                  {isReply && pageTo >= parts.length && (
                    <div className="mt-2 shrink-0 border-t border-line text-base">
                      <AskBox selection={null} draft={draft} voice={voice} home={home} onDraft={(text) => store.dispatch({ type: "draft", where: "popover", text })}
                        onAsk={(_, question) => store.ask({ nodeId: node.id, selection: WHOLE_SLIDE, preset: null, question, source: "popover" })} onArrow={(to) => (to === "next" ? goOn() : goBack())} />
                    </div>
                  )}
                  {!spot && (
                    <div className="shrink-0">
                      <Way at={step && !(loop.play && startsWith) ? steps.indexOf(step) : -1} steps={steps.length} isWriting={isWriting} canBack={track.canBack || pages.at > 0} onBack={goBack} onNext={canNext && !loop.resumes ? goOn : undefined}
                        play={loop.play && step && (
                          <>
                            <button type="button" data-play={playing ? "playing" : "paused"} onClick={onPlay} aria-label={startsWith ?? (playing ? copy.play.pause : copy.play.goOn)} title={`${playing ? copy.play.pause : copy.play.goOn} (Space)`}
                              className={cx("h-7 shrink-0 cursor-pointer rounded-md hover:bg-soft", startsWith ? "flex items-center gap-1.5 whitespace-nowrap px-2 text-sm font-medium" : "grid w-7 place-items-center")}>
                              <Icon name={playing ? "pause" : "play"} size={15} />{startsWith}
                            </button>
                            {countdown && <Countdown key={`${step.id} ${countdown.ms}`} ms={countdown.ms} />}
                          </>
                        )} />
                    </div>
                  )}
                </Fragment>
              )}
              {spot && (
                // While a drawing grows, the box stays the same one and keeps what's typed in it.
                <div key={spot.kind === "drawing" ? "drawing" : String(spot.bbox)} className={cx("text-base", says && "mt-2.5 border-t border-line")}>
                  <AskBox selection={spot} draft={draft} voice={voice} off={off} home={home} onDraft={(text) => store.dispatch({ type: "draft", where: "popover", text })} onAsk={onAsk} />
                </div>
              )}
            </div>
          )}
          {lines.length > 0 && (
            <div className={cx(box, "border-(--color-track) text-[14.5px]")}>
              {lines.map((l) => (
                <div key={l.kind} data-news={l.kind} className="flex items-center justify-between gap-2 py-1.5 pl-3.5 pr-1.5">
                  <p className="min-w-0 leading-snug [overflow-wrap:anywhere]">{wordsFor(l, { talk, nodes })}</p>
                  <button type="button" onClick={() => onNews(l.items[0])} className={cx("h-8 shrink-0 cursor-pointer rounded-md px-3 text-sm font-semibold text-ink", ACT_LOOK[l.kind])}>{ACTION[l.kind]}</button>
                </div>
              ))}
              <div className="flex justify-end pb-1.5 pr-1.5">
                <button type="button" onClick={() => store.dispatch({ type: "notNow" })} className={cx(textButton, "font-medium text-ink-dim")}>{copy.companion.stay}</button>
              </div>
            </div>
          )}
          {bar && (
            <div role="group" aria-label={words.around} className={cx(box, "flex flex-wrap items-center gap-0.5 border-(--color-track) p-1")}>
              {!says && teaching && <Arrows canBack={track.canBack} onBack={goBack} onNext={goOn} />}
              <AroundButtons context={context} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A thing on the slide, as if they had selected it. */
const selectionOf = ({ kind, bbox, text }: FrameTarget): FrameSelection => ({ kind: "region", bbox, text, ...((kind === "figure" || kind === "arrow" || !text) && { visual: true }) });

/** How high everything in it is at this width. It's measured, because only the browser knows. */
function sizeOf(el: HTMLElement, width: number, stage: Size): Size {
  const was = el.style.width;
  el.style.width = `${width}px`;
  const r = el.getBoundingClientRect();
  el.style.width = was;
  return { w: Math.min(stage.w - 16, width), h: Math.ceil(r.height) };
}

/** News goes away by itself, but not while someone is reading it, and time only counts while the page is in front of them. */
function useQuiet(said: string, items: number, onQuiet: () => void) {
  const [held, setHeld] = useState(false);
  const quiet = useRef(onQuiet);
  useEffect(() => { quiet.current = onQuiet; });
  useEffect(() => {
    if (!said || held) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(() => quiet.current(), newsMs(items));
    };
    run();
    document.addEventListener("visibilitychange", run);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", run); };
  }, [said, items, held]);
  // A pointer that was resting there when the bubble came up isn't reading it. One that moves over it is.
  return { onPointerMove: () => setHeld(true), onPointerLeave: () => setHeld(false), onFocus: () => setHeld(true), onBlur: () => setHeld(false) };
}

/**
 * Moves the cursor from where its tip is now to its new place, along the line when it traces one. Never when the window changes
 * size.
 */
function useCursor(now: { about: string; at: GuidePlace } | null, carried: Point | null, aim: Aim, stage: Size, size: number) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<{ stage: Size; about: string; at: GuidePlace } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !now) return;
    const was = last.current;
    const { about, at: place } = now;
    // In the student's hand it's where they hold it. Let go, it sets off from there.
    last.current = { stage, about: carried ? "carried" : about, at: carried ? { ...place, tip: carried } : place };
    const isRunning = el.getAnimations().length > 0;
    const halt = () => { for (const a of el.getAnimations()) a.cancel(); };
    // Also with movement switched off: where he goes shows what he's talking about.
    if (carried || was?.stage !== stage) return halt();
    const traces = aim.move === "trace" && was.about !== about;
    let from = was.at.tip;
    if (from.x === place.tip.x && from.y === place.tip.y && !traces) return;
    if (isRunning) {
      // Cut short: it goes on from where it is at this moment.
      const at = new DOMMatrix(getComputedStyle(el).transform);
      const tip = tipOf(was.at.side);
      from = { x: at.e + tip.x * size, y: at.f + tip.y * size };
      halt();
    }
    const tip = tipOf(place.side);
    const to = (p: Point) => `translate(${p.x - tip.x * size}px, ${p.y - tip.y * size}px)`;
    let way: [Keyframe[], KeyframeAnimationOptions] = [[{ transform: to(from) }, { transform: to(place.tip) }], { duration: MOVE_MS, easing: "cubic-bezier(0.3, 0, 0.2, 1)" }];
    if (traces && aim.at && aim.to) {
      const slide = fitCanvas(stage);
      const line = traceOf(onStage(aim.at.bbox, slide), onStage(aim.to.bbox, slide));
      const whole = TRACE_MS.there + TRACE_MS.along + 150;
      way = [[
        { transform: to(from), easing: "ease-in-out" }, { transform: to(line.from), offset: TRACE_MS.there / whole, easing: "ease-in-out" },
        { transform: to(line.to), offset: (TRACE_MS.there + TRACE_MS.along) / whole, easing: "ease-out" }, { transform: to(place.tip) },
      ], { duration: whole }];
    }
    el.animate(...way);
  }, [now, carried, aim, stage, size]);
  return ref;
}

/**
 * The panels the student has open over the stage (data-overlay: settings, the course map), in the stage's own coordinates.
 * Measured by layout, not on screen, so a panel still sliding in counts where it will stop.
 */
function openPanels(home: HTMLElement | null): Rect[] {
  if (!home) return [];
  const origin = laidOut(home);
  return [...document.querySelectorAll<HTMLElement>("[data-overlay]")].map((el) => {
    const at = laidOut(el);
    return { x: at.x - origin.x, y: at.y - origin.y, w: el.offsetWidth, h: el.offsetHeight };
  });
}

/** What a card game is played with: the cards, the places they go to, and the button for the next question. */
const IN_A_GAME: FrameTarget["kind"][] = ["card", "option", "box", "control"];

/** How much of the stage can be seen, where the slide is larger than the window on it (deck/phone.tsx). null: all of it. */
function viewOf(home: HTMLElement | null): Size | null {
  const main = home?.parentElement;
  if (!main) return null;
  const view = { w: main.clientWidth, h: main.clientHeight - home.offsetTop };
  return view.w < home.clientWidth || view.h < home.clientHeight ? view : null;
}

/** Where an element sits on the page by layout alone, before any transform. */
function laidOut(el: HTMLElement) {
  let x = 0, y = 0;
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) { x += e.offsetLeft; y += e.offsetTop; }
  return { x, y };
}
