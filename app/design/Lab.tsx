"use client";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { copy } from "@/lib/copy";
import { PRESET_OUTPUT } from "@/lib/interactions";
import { PRESETS, type Preset } from "@/lib/types";
import { KindIcon, Leaf, Plant, Scene, Sprout, type Kind, type Mood } from "./art";
import { LOOKS, SCREENS, type Look, type Screen } from "./options";

/* ---------- sample data: the VLA deck with a few questions already asked ---------- */
const SLIDES = [
  "A VLA is a vision-language model that also writes motor commands", "Robot control became next-token prediction once actions had a tokenizer",
  "Three shifts in four years", "π0.5 thinks in words, then moves in flows", "π0.5 learns in tokens, then acts in flows",
  "In 2026 the question moved to “can it improve”", "A VLA buys generalization and pays in latency",
];
const BRANCHES: { on: number; label: string; title: string; depth: number }[] = [
  { on: 2, label: "2.a", title: "What a tokenizer does to a movement", depth: 1 },
  { on: 4, label: "4.a", title: "Ten flow steps, one at a time", depth: 1 },
  { on: 4, label: "4.b", title: "What the KV arrow carries", depth: 1 },
  { on: 4, label: "4.b.1", title: "Why the prefix is only read once", depth: 2 },
];
const NOW = 4;
const ANSWER = "The dashed arrow carries what Gemma has already worked out about the images and the instruction. The action expert reads it at every flow step, so the big model only has to run once.";

type Ask = "open" | "working" | "ready" | "read";

export function Lab({ look, screen, bare }: { look: Look; screen: Screen; bare: boolean }) {
  const href = (l: Look, s: Screen) => `/design?look=${l}&screen=${s}`;
  return (
    <div className="lab" data-look={look}>
      {!bare && (
        <nav className="switch" aria-label="Workbench">
          <div>{LOOKS.map((l) => <Link key={l.id} href={href(l.id, screen)} aria-current={l.id === look}>{l.name}</Link>)}</div>
          <div>{SCREENS.map((s) => <Link key={s.id} href={href(look, s.id)} aria-current={s.id === screen}>{s.name}</Link>)}</div>
        </nav>
      )}
      <div className="view">
        {screen === "home" ? <Home /> : screen === "parts" ? <Parts /> : <Learn map={screen === "map"} chat={screen === "chat"} />}
      </div>
    </div>
  );
}

/* ---------- the slide ---------- */
function Learn({ map, chat }: { map: boolean; chat: boolean }) {
  const [ask, setAsk] = useState<Ask>(map || chat ? "read" : "open");
  const [preset, setPreset] = useState<Preset>("visual");
  const grew = ask === "ready" || ask === "read";
  const kind = PRESET_OUTPUT[preset].kind;
  useEffect(() => {
    if (ask !== "working") return;
    const t = setTimeout(() => setAsk("ready"), 1900);
    return () => clearTimeout(t);
  }, [ask]);
  const mood: Mood = ask === "working" ? "thinking" : ask === "ready" ? "happy" : "idle";
  return (
    <main className={`learn ${chat ? "with-chat" : ""}`}>
      <Scene />
      <header className="bar">
        <button className="round" aria-label={copy.deck.backToCourses}><Back /></button>
        <strong>VLAs in one sitting</strong>
        <span className="grow" />
        <button className="pill"><Leaf size={16} /> {copy.tree.title}</button>
      </header>
      <section className="stage">
        <div className="sheet">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/design/slide.jpg" alt="Slide 4 of the sample deck" />
          <button className="mark" style={box(48.9, 57.5, 4.6, 6.5)} aria-label="What you pointed at" onClick={() => setAsk("open")} />
          {ask !== "open" && (
            <button className={`tag ${ask === "working" ? "working" : kind}`} style={{ left: "50%", top: "64.6%" }} onClick={() => setAsk(ask === "working" ? "working" : "read")}
              aria-label={ask === "working" ? copy.marker.working : copy.marker.slidesReady(1)}>
              {ask === "working" ? <i className="dots"><b /><b /><b /></i> : <KindIcon kind={kind} size={18} />}
            </button>
          )}
          <span className="tag text" style={{ left: "26%", top: "33%" }}><KindIcon kind="text" size={18} /></span>
          {ask === "open" && <Popover onPick={(p) => { setPreset(p); setAsk("working"); }} />}
          {ask === "read" && !map && !chat && <Result kind={kind} preset={preset} onAgain={() => setAsk("open")} />}
        </div>
      </section>
      {map && <CourseMap />}
      {chat && <Chat />}
      <footer className="stembar">
        <button className="round" aria-label={copy.deck.previous}><Back /></button>
        <Stem extra={grew && !map && !chat} />
        <button className="round" aria-label={copy.deck.next}><Back flip /></button>
        <button className="go ask">{copy.deck.question}</button>
        <div className="friend">
          {ask === "ready" && (
            <div className="say" role="status">
              <p>{kind === "slide" ? copy.companion.slideReady("4.c", "The KV arrow, drawn") : copy.companion.answerReady("4")}</p>
              <div><button className="go small" onClick={() => setAsk("read")}>{kind === "slide" ? copy.companion.open : copy.companion.read}</button><button className="quiet" onClick={() => setAsk("read")}>{copy.companion.stay}</button></div>
            </div>
          )}
          <button aria-label={copy.companion.openChat}><Sprout mood={mood} leaves={grew ? 4 : 3} size={84} /></button>
        </div>
      </footer>
    </main>
  );
}

const box = (left: number, top: number, width: number, height: number): CSSProperties => ({ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` });

function Chips({ onPick }: { onPick?: (p: Preset) => void }) {
  const group = (kind: "text" | "slide", title: string) => (
    <div className={`chips ${kind}`}>
      <p>{title}</p>
      <div>{PRESETS.filter((p) => PRESET_OUTPUT[p].kind === kind).map((p) => (
        <button key={p} onClick={() => onPick?.(p)}><span><KindIcon kind={kind} size={16} /></span>{copy.presets[p]}</button>
      ))}</div>
    </div>
  );
  return <>{group("text", "Answer me here")}{group("slide", "Build me a slide")}</>;
}

function Popover({ onPick }: { onPick: (p: Preset) => void }) {
  return (
    <div className="card pop" style={{ left: "57%", top: "50%" }} role="dialog" aria-label={copy.ask.placeholder}>
      <div className="field"><input aria-label={copy.ask.placeholder} placeholder={copy.ask.placeholder} /><button className="go ask small">{copy.ask.submit}</button></div>
      <Chips onPick={onPick} />
    </div>
  );
}

function Result({ kind, preset, onAgain }: { kind: Kind; preset: Preset; onAgain: () => void }) {
  return (
    <div className="card pop" style={{ left: "57%", top: "50%" }}>
      <strong>{copy.presets[preset]}</strong>
      {kind === "text" ? <p className="answer">{ANSWER}</p> : <SlideLink label="4.c" title="The KV arrow, drawn" />}
      <button className="quiet" onClick={onAgain}>{copy.marker.askAgain}</button>
    </div>
  );
}

const SlideLink = ({ label, title }: { label: string; title: string }) => (
  <button className="link"><span className="badge slide"><KindIcon kind="slide" size={18} /></span><span><b>{title}</b><small>{copy.marker.openSlide(label)}</small></span></button>
);

/* ---------- the stem: where you are, and where the course has grown ---------- */
function Stem({ extra }: { extra: boolean }) {
  return (
    <ol className="stem" aria-label="Slides">
      {SLIDES.map((title, i) => {
        const n = i + 1;
        const leaves = BRANCHES.filter((b) => b.on === n).length + (extra && n === NOW ? 1 : 0);
        return (
          <li key={n} className={n === NOW ? "now" : n < NOW ? "seen" : ""}>
            <span className="leaves">{Array.from({ length: leaves }, (_, k) => <i key={k} style={{ "--turn": `${(k - (leaves - 1) / 2) * 44}deg` } as CSSProperties}><Leaf size={n === NOW ? 24 : 19} tone={k % 2 ? "leaf-deep" : "leaf"} /></i>)}</span>
            <button title={title} aria-label={`Slide ${n}: ${title}`} aria-current={n === NOW ? "page" : undefined}>{n}</button>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- course map ---------- */
function CourseMap() {
  const rows = SLIDES.flatMap((title, i) => [{ label: String(i + 1), title, depth: 0 }, ...BRANCHES.filter((b) => b.on === i + 1)]);
  const H = 58;
  const x = (d: number) => 34 + d * 46;
  return (
    <aside className="panel map" aria-label={copy.tree.title}>
      <h2>{copy.tree.title}</h2>
      <div className="rows" style={{ height: rows.length * H }}>
        <svg width="200" height={rows.length * H} aria-hidden>
          <path d={`M34 ${H / 2}V${(rows.findLastIndex((r) => !r.depth) + 0.5) * H}`} stroke="var(--leaf-deep)" strokeWidth="8" strokeLinecap="round" />
          {rows.map((r, i) => {
            if (!r.depth) return null;
            const p = rows.findLastIndex((q, k) => k < i && q.depth === r.depth - 1);
            return <path key={i} d={`M${x(r.depth - 1)} ${(p + 0.5) * H}V${(i + 0.5) * H - 22}q0 22 ${46 - 14} 22`} stroke="var(--leaf)" strokeWidth="5" strokeLinecap="round" fill="none" />;
          })}
        </svg>
        {rows.map((r) => (
          <button key={r.label} className={`${r.depth ? "branch" : "trunk"} ${r.label === String(NOW) ? "now" : ""}`} style={{ height: H, paddingLeft: x(r.depth) - 20 }}>
            <span>{r.depth ? <Leaf size={30} turn={90} /> : r.label}</span>
            <span className="name">{r.title}{r.depth > 0 && <small>{r.label}</small>}</span>
          </button>
        ))}
      </div>
    </aside>
  );
}

/* ---------- chat ---------- */
function Chat() {
  return (
    <aside className="panel chat" aria-label={copy.chat.title}>
      <div className="talk">
        <p className="me">what is the KV arrow for?</p>
        <div className="them"><span className="badge text"><KindIcon kind="text" size={18} /></span><div><p>{ANSWER}</p><button className="quiet">{copy.answer.makeSlide}</button></div></div>
        <p className="me">can you draw that?</p>
        <div className="them"><Sprout size={40} leaves={3} mood="happy" /><div><p>{copy.companion.slidesReady(1).replace("1 slides", "a slide")}</p><SlideLink label="4.b" title="What the KV arrow carries" /></div></div>
      </div>
      <div className="field"><input aria-label={copy.ask.placeholderSlide} placeholder={copy.ask.placeholderSlide} /><button className="go ask small">{copy.chat.send}</button></div>
    </aside>
  );
}

/* ---------- courses ---------- */
function Home() {
  const courses = [
    { title: "VLAs in one sitting", slides: 7, branches: 5, tone: "sky" },
    { title: "Cell biology, week 3", slides: 14, branches: 8, tone: "grape" },
    { title: "The French Revolution", slides: 5, branches: 1, tone: "coral" },
  ];
  return (
    <main className="home">
      <Scene />
      <header><Sprout size={72} leaves={3} mood="happy" /><h1>{copy.home.heading}</h1><button className="go">{copy.home.newCourse}</button></header>
      <div className="courses">{courses.map((c) => (
        <article key={c.title}>
          <div className={`art ${c.tone}`}><Plant {...c} /></div>
          <h2>{c.title}</h2>
          <p>{copy.home.slideCount(c.slides)}, and {c.branches === 1 ? "1 you asked for" : `${c.branches} you asked for`}</p>
          <button className="go small">{copy.home.resume}</button>
        </article>
      ))}</div>
      <button className="drop"><Leaf size={34} /><span>{copy.home.dropHint}</span></button>
    </main>
  );
}

/* ---------- parts ---------- */
function Parts() {
  const colours = [["leaf", "New slide"], ["sky", "Written answer"], ["petal", "Animation (later)"], ["sun", "You: asking, and where you are"], ["coral", "Didn't work"], ["grape", "The companion"]];
  return (
    <main className="parts">
      <section><h2>Colours and what they mean</h2><div className="swatches">{colours.map(([c, use]) => <div key={c}><i style={{ background: `var(--${c})` }} /><b>{use}</b></div>)}</div></section>
      <section><h2>Asking</h2><div className="card"><Chips /></div></section>
      <section><h2>Markers</h2><div className="line">
        <span className="tag still working"><i className="dots"><b /><b /><b /></i></span><span className="tag still text"><KindIcon kind="text" size={18} /></span>
        <span className="tag still slide"><KindIcon kind="slide" size={18} />2</span><span className="tag still motion"><KindIcon kind="motion" size={18} /></span><span className="tag still failed">!</span></div></section>
      <section><h2>Buttons</h2><div className="line"><button className="go ask">{copy.ask.submit}</button><button className="go">{copy.home.resume}</button><button className="pill">{copy.tree.title}</button><button className="quiet">{copy.companion.stay}</button><button className="round" aria-label={copy.deck.next}><Back flip /></button></div></section>
      <section className="wide"><h2>The companion grows a leaf with every slide you ask for</h2><div className="line moods">{([["idle", 1], ["thinking", 2], ["happy", 3], ["oops", 4], ["idle", 5]] as const).map(([m, n], i) => <Sprout key={i} mood={m} leaves={n} size={104} />)}</div></section>
    </main>
  );
}

const Back = ({ flip }: { flip?: boolean }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden style={flip ? { transform: "scaleX(-1)" } : undefined}><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
