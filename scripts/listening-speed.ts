// How fast his listening is: the old way, a pass from Deepgram and the browser's own connection to it, against ours, a ticket
// and a connection through our server (lib/voice.ts). It says a sentence once with Deepgram's voice, plays it into both in
// real time, and prints the averages, in ms: from pressing V until sound is flowing, until the first words, and from the end
// of the sentence until it's known to be over. Costs about a cent.
//
//   pnpm tsx scripts/listening-speed.ts http://localhost:3111 [rounds]
//   pnpm tsx scripts/listening-speed.ts own [rounds]
//
// The app's address must be one that is running. "own" runs our side in this process instead, for when the dev server is busy
// with other things: everything but the ticket's own request (30 to 90 ms on :3111, `pnpm timings local --only=token`). The old way asks Deepgram with DEEPGRAM_API_KEY from .env.local.
import { existsSync } from "node:fs";
import path from "node:path";
import { WebSocket } from "ws";
import { COOKIE, newToken } from "../lib/account/cookie";
import { CHECK_HEADER } from "../lib/account/check";
import type { VoicePass } from "../lib/types";

const ENV = path.resolve(import.meta.dirname, "../.env.local");
if (existsSync(ENV)) process.loadEnvFile(ENV);
const base = process.argv[2] ?? "http://localhost:3111", rounds = Number(process.argv[3] ?? 6);
const key = process.env.DEEPGRAM_API_KEY!;
const PIECE = 3200, SENTENCE = "Why does the water in the tank stay dirty after the filter?";

async function sentence(): Promise<Buffer> {
  const res = await fetch("https://api.deepgram.com/v1/speak?model=aura-2-hermes-en&encoding=linear16&sample_rate=16000&container=none", {
    method: "POST", headers: { Authorization: `Token ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ text: SENTENCE }),
  });
  if (!res.ok) throw new Error(`speak ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

const { listenUrl, voicePass } = await import("../lib/voice");
const ways: Record<string, () => Promise<VoicePass>> = {
  before: async () => {
    // The page asked our server, which asked Deepgram; the first of the two is left out here, so this is a little too fast.
    const res = await fetch("https://api.deepgram.com/v1/auth/grant", { method: "POST", headers: { Authorization: `Token ${key}`, "Content-Type": "application/json" }, body: '{"ttl_seconds":30}' });
    return { url: listenUrl([]), token: ((await res.json()) as { access_token: string }).access_token, expiresIn: 30 };
  },
  now: async () => {
    if (base === "own") return voicePass(new Request("http://localhost:39111/"), { who, address: null }, null);
    const res = await fetch(`${base}/api/voice/token`, {
      method: "POST", headers: { cookie: `${COOKIE}=${who}`, "content-type": "application/json", [CHECK_HEADER]: "scripts/listening-speed" }, body: '{"courseId":null}',
    });
    if (!res.ok) throw new Error(`ticket ${res.status}: ${await res.text()}`);
    return res.json();
  },
};
const who = newToken();

async function once(way: () => Promise<VoicePass>, sound: Buffer) {
  const t0 = performance.now(), since = () => Math.round(performance.now() - t0);
  const pass = await way(), passed = since();
  const ws = new WebSocket(pass.url, ["bearer", pass.token]);
  const waiting: Buffer[] = [];
  let open = 0, first = 0, ended = 0, over = 0, sent = 0, words = "";
  ws.on("open", () => { open = since(); for (const p of waiting.splice(0)) ws.send(p); });
  const done = new Promise<void>((ok, no) => {
    ws.on("error", no);
    ws.on("close", () => ok());
    ws.on("message", (d) => {
      const m = JSON.parse(String(d)) as { type: string; event?: string; transcript?: string };
      if (m.type !== "TurnInfo" || !m.transcript) return;
      first ||= since();
      if (m.event === "EndOfTurn") { over = since(); words = m.transcript; ws.send('{"type":"CloseStream"}'); ws.close(); }
    });
  });
  // They begin to speak as they press, a tenth of a second at a time, and are silent after.
  const from = performance.now();
  const talk = setInterval(() => {
    while (sent * 100 <= performance.now() - from) {
      const piece = sound.subarray(sent * PIECE, (sent + 1) * PIECE);
      if (!piece.length && !ended) ended = since();
      const out = piece.length === PIECE ? piece : Buffer.concat([piece, Buffer.alloc(PIECE - piece.length)]);
      if (ws.readyState === WebSocket.OPEN) ws.send(out); else waiting.push(out);
      sent++;
    }
  }, 20);
  const late = setTimeout(() => ws.close(), 15_000);
  await done;
  clearInterval(talk); clearTimeout(late);
  return { pass: passed, open, first, over: over - ended, words };
}

const sound = await sentence();
const got: Record<string, Awaited<ReturnType<typeof once>>[]> = { before: [], now: [] };
await once(ways.now, sound); // the dev server compiles the route on its first call
for (let i = 0; i < rounds; i++) for (const name of ["before", "now"]) got[name].push(await once(ways[name], sound));
const mean = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
console.log(`${rounds} rounds each, ${(sound.length / 32_000).toFixed(1)} s of speech, ${base}`);
for (const [name, rs] of Object.entries(got)) {
  console.log(`${name.padEnd(7)} pass ${mean(rs.map((r) => r.pass))}  connected ${mean(rs.map((r) => r.open))}  first words ${mean(rs.map((r) => r.first))}  over ${mean(rs.map((r) => r.over))} after the last word   "${rs[0].words}"`);
}
process.exit(0);
