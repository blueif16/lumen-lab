// The only place that knows our Deepgram key for listening. Server-side only.
//
// The student's sound goes through our server to Deepgram, and the words come back the same way. Until Dec 24 the browser
// talked to Deepgram itself, with a 30-second pass made from our key. Such a pass opens everything our account can do with
// speech, not only listening: with one, a visitor had any text of their own spoken, and nothing could end a connection once
// it was open (docs/design/safety.md). Deepgram has no smaller pass. Now nothing of Deepgram's leaves the server.
//
// The browser asks POST /api/voice/token for a ticket of our own: signed here, good for one connection within 30 seconds, and
// for nothing else. With it, it connects to `listen` below, which passes sound one way and Deepgram's messages the other,
// unchanged, so the page's side (lib/client/voice.ts) is the same as before. Each minute of sound is paid for (lib/budget.ts).
//
// Two doors lead to `listen`. On Vercel, the route app/api/voice/listen takes the WebSocket. Anywhere else Next.js can't take
// one, so the first ticket opens a small server of its own beside it (localDoor), with the same code behind it.
// Flux is made for conversation: it says when a sentence has begun, when it's probably over, and when it's surely over.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { isHttps } from "./account/cookie";
import type { OwnerId } from "./account/owner";
import { pay, type Payer } from "./budget";
import { takeLease } from "./db/shared";
import { latestPack } from "./ingest/pack";
import type { VoicePass } from "./types";

const URL_BASE = "wss://api.deepgram.com/v2/listen";
export const SAMPLE_RATE = 16_000;
/** English, Spanish, French, German, Hindi, Russian, Portuguese, Japanese, Italian and Dutch, and it hears which. */
const MODEL = "flux-general-multi";
/** How sure it has to be that a sentence is over: probably, and surely. */
const SURE = { maybe: 0.5, done: 0.7 };
/** After this much silence it's over in any case. Else a "next" that comes later would count as the rest of the sentence. */
const SILENCE_MS = 1500;
const MAX_TERMS = 60;
/** The browser connects right away. */
const TICKET_SECONDS = 30;

/** Where we connect, and what we ask for there. `terms`: words of the course that are hard to hear right. */
export function listenUrl(terms: string[]): string {
  const query = new URLSearchParams({
    model: MODEL, encoding: "linear16", sample_rate: String(SAMPLE_RATE), eager_eot_threshold: String(SURE.maybe), eot_threshold: String(SURE.done), eot_timeout_ms: String(SILENCE_MS),
  });
  for (const term of terms.slice(0, MAX_TERMS)) query.append("keyterm", term);
  return `${URL_BASE}?${query}`;
}

const keyOrThrow = () => {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new Error("DEEPGRAM_API_KEY is not set (see .env.example)");
  return key;
};

/* ---------- the ticket ---------- */

export interface Ticket {
  who: OwnerId;
  /** Where they ask from, as lib/budget.ts hashes it. */
  address: string | null;
  /** A course they may open: its words help the speech model. */
  courseId: string | null;
  /** Until when it opens a connection, ms. */
  until: number;
  /** Makes each one different, so that each opens one connection. */
  once: string;
}

/** Signed with a key of its own, made from the one we have anyway, so there's nothing more to set up or to keep secret. */
const sign = (body: string) => createHmac("sha256", createHmac("sha256", keyOrThrow()).update("lumen: tickets for listening").digest()).update(body).digest("base64url");

export function makeTicket(t: Omit<Ticket, "until" | "once">, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...t, until: now + TICKET_SECONDS * 1000, once: randomBytes(9).toString("base64url") } satisfies Ticket)).toString("base64url");
  return `${body}.${sign(body)}`;
}

/** The ticket, if we signed it and it's still good. */
export function readTicket(token: string | null | undefined, now = Date.now()): Ticket | null {
  const [body, seal, more] = token?.split(".") ?? [];
  if (!body || !seal || more !== undefined) return null;
  const [want, got] = [Buffer.from(sign(body)), Buffer.from(seal)];
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const ticket = JSON.parse(Buffer.from(body, "base64url").toString()) as Ticket;
  return ticket.until > now ? ticket : null;
}

/** A browser can't send headers with a WebSocket, so the ticket comes as the second of its protocols: "bearer, <ticket>". */
export const ticketIn = (protocols: string | null | undefined): Ticket | null => {
  const [kind, token] = protocols?.split(",").map((p) => p.trim()) ?? [];
  return kind === "bearer" ? readTicket(token) : null;
};

/** Where to listen, and the ticket for it. */
export async function voicePass(request: Request, payer: Payer, courseId: string | null): Promise<VoicePass> {
  const token = makeTicket({ ...payer, courseId });
  if (process.env.VERCEL) return { url: `${isHttps(request) ? "wss" : "ws"}://${new URL(request.url).host}/api/voice/listen`, token, expiresIn: TICKET_SECONDS };
  const { hostname, port } = new URL(request.url);
  return { url: `ws://${hostname}:${await localDoor(Number(port) || 3000)}/`, token, expiresIn: TICKET_SECONDS };
}

/* ---------- the course's words ---------- */

const g = globalThis as unknown as {
  __lumenTerms?: Map<string, { terms: string[]; at: number }>;
  __lumenDoor?: Promise<number>;
  /** What the local door does with a connection: the newest of this file, also after a hot reload. */
  __lumenListen?: typeof listen;
};
const known = (g.__lumenTerms ??= new Map());
const TERMS_MS = 10 * 60_000;

/** Kept a while: the route that gives the ticket reads them, so the connection that follows needn't wait for them. */
export async function termsOf(courseId: string | null, now = Date.now()): Promise<string[]> {
  if (!courseId) return [];
  const have = known.get(courseId);
  if (have && now - have.at < TERMS_MS) return have.terms;
  const pack = await latestPack(courseId);
  const terms = [...new Set(pack?.json.records.flatMap((r) => r.digest.concepts) ?? [])];
  if (known.size > 500) known.clear();
  known.set(courseId, { terms, at: now });
  return terms;
}

/* ---------- listening ---------- */

export const listening = {
  /** Vercel ends a function after 300 s. Before that, between two sentences, we end the connection, and the page makes a new one. */
  longestMs: 270_000,
  /** In the middle of a sentence it may go on until here. */
  lastMs: 290_000,
  /** An open microphone sends all the time, silence too. None for this long: the page is gone. */
  silentMs: 15_000,
  /** How long the last words may take to come. */
  lastWordsMs: 5000,
  minuteMs: 60_000,
};
const BYTES_A_SECOND = SAMPLE_RATE * 2;
/** Sound kept while Deepgram's connection is made, and the largest piece: the page keeps some seconds itself, and sends them at once. */
const MAX_WAITING = 60 * BYTES_A_SECOND;
/** All that a page may tell Deepgram besides sound: end the sentence now, and that was all. */
const MAY_SAY = new Set(["ForceEndTurn", "CloseStream"]);
/** Why we close, for the page's log. 4000 and up are ours to use. */
const WHY = { over: 1000, badTicket: 4401, spent: 4429, tooMuch: 1009, deepgram: 1011 } as const;

const textOf = (data: RawData) => (Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer)).toString("utf8");
const parsed = (text: string): { type?: string; event?: string } | null => {
  try { return JSON.parse(text); } catch { return null; }
};

/**
 * One connection from a page: its sound goes to Deepgram, and what Deepgram says comes back as it is. Returns at once; the
 * connection lives on by itself. It ends when either side ends it, when nothing is heard from the page any more, when the
 * minutes are used up, or in time before the function does.
 */
export function listen(page: WebSocket, ticket: Ticket, connect = (url: string) => new WebSocket(url, { headers: { Authorization: `Token ${keyOrThrow()}` } })) {
  const began = Date.now();
  let deepgram: WebSocket | null = null;
  const waiting: (Buffer | string)[] = [];
  let kept = 0, heard = 0, minutes = 1, speaking = false, ending = false, lastFrom = began;

  const end = (why: keyof typeof WHY) => {
    clearInterval(watch);
    if (page.readyState === WebSocket.OPEN) page.close(WHY[why], why);
    if (deepgram && deepgram.readyState < WebSocket.CLOSING) deepgram.terminate();
  };
  /** Asks for the last words; Deepgram closes after them, and then so do we. */
  const finish = () => {
    if (ending) return;
    ending = true;
    for (const type of MAY_SAY) tell(JSON.stringify({ type }));
    setTimeout(() => end("over"), listening.lastWordsMs).unref?.();
  };
  const tell = (what: Buffer | string) => {
    if (deepgram?.readyState === WebSocket.OPEN) return deepgram.send(what);
    kept += what.length;
    if (kept > MAX_WAITING) return end("tooMuch");
    waiting.push(what);
  };
  /** Paid for by the minute, by the clock or by the sound, whichever is more: sound can be sent faster than it's spoken. */
  const payMore = async () => {
    const used = Math.max(Date.now() - began, (heard / BYTES_A_SECOND) * 1000) / listening.minuteMs;
    const more = Math.ceil(used) - minutes;
    if (more <= 0 || ending) return;
    minutes += more;
    if (await pay(ticket, "listening", more)) finish();
  };

  // Before anything is waited for, so that no sound is missed.
  page.on("message", (data, isBinary) => {
    lastFrom = Date.now();
    if (ending) return;
    if (isBinary) {
      const sound = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer);
      heard += sound.length;
      void payMore();
      return tell(sound);
    }
    const type = parsed(textOf(data))?.type;
    if (type && MAY_SAY.has(type)) tell(JSON.stringify({ type }));
  });
  page.on("close", () => {
    clearInterval(watch);
    if (deepgram && deepgram.readyState < WebSocket.CLOSING) deepgram.terminate();
  });
  page.on("error", () => end("over"));

  const watch = setInterval(() => {
    const now = Date.now(), open = now - began;
    if (now - lastFrom > listening.silentMs) return end("over");
    if (open > listening.lastMs || (open > listening.longestMs && !speaking)) return finish();
    void payMore();
  }, Math.min(1000, listening.longestMs / 4));
  watch.unref?.();

  // Each ticket opens one connection, whichever server it comes to. Nobody's words wait for this: it runs beside them.
  void takeLease(`listen:${ticket.once}`, 2 * TICKET_SECONDS * 1000, `${began}:${randomBytes(4).toString("hex")}`)
    .then((mine) => { if (!mine) end("badTicket"); }, (e: unknown) => console.error("[voice] couldn't check a ticket:", (e as Error).message));

  void termsOf(ticket.courseId).catch(() => []).then((terms) => {
    if (page.readyState !== WebSocket.OPEN) return;
    const ws = (deepgram = connect(listenUrl(terms)));
    ws.on("open", () => { for (const what of waiting.splice(0)) ws.send(what); });
    ws.on("message", (data, isBinary) => {
      if (isBinary) return;
      const text = textOf(data), m = parsed(text);
      if (m?.type === "TurnInfo") speaking = m.event === "EndOfTurn" ? false : speaking || m.event === "StartOfTurn";
      if (m?.type === "Error") console.error("[voice] deepgram:", text.slice(0, 300));
      if (page.readyState === WebSocket.OPEN) page.send(text);
    });
    ws.on("error", (e) => { console.error("[voice] deepgram:", e.message); end("deepgram"); });
    ws.on("close", () => end("over"));
  }).catch((e: unknown) => { console.error("[voice]", (e as Error).message); end("deepgram"); });
}
g.__lumenListen = listen;

/* ---------- the door beside a server that takes no WebSockets ---------- */

/** Pieces are a tenth of a second (3,200 bytes); a minute's worth in one message is already strange. */
export const MAX_PIECE = 256 * 1024;

/** The port of the local door, opened on the first ticket and then kept: the app's own port and 1000, or any that is free. */
function localDoor(appPort: number): Promise<number> {
  return (g.__lumenDoor ??= new Promise<number>((opened, failed) => {
    const server = createServer((_, res) => res.writeHead(426).end());
    const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_PIECE });
    server.on("upgrade", (req: IncomingMessage, socket, head) => {
      const ticket = ticketIn(req.headers["sec-websocket-protocol"]);
      if (!ticket) return void socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      sockets.handleUpgrade(req, socket, head, (ws) => g.__lumenListen!(ws, ticket));
    });
    const wanted = appPort + 1000;
    server.on("error", (e: NodeJS.ErrnoException) => {
      if (e.code === "EADDRINUSE" && !server.listening) return void server.listen(0);
      g.__lumenDoor = undefined;
      failed(e);
    });
    server.on("listening", () => {
      const { port } = server.address() as AddressInfo;
      console.log(`[voice] listening goes through port ${port}`);
      opened(port);
    });
    server.listen(wanted < 65_536 ? wanted : 0);
    server.unref();
  }));
}
