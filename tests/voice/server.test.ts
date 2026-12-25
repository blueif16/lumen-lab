// Our side of listening: the ticket, and the connection that carries sound to Deepgram and words back. Deepgram is a pretend
// one here, a WebSocket server in this process; everything else is the real thing, the local door included.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import type { AddressInfo } from "node:net";
import { listen, listening, listenUrl, makeTicket, readTicket, ticketIn, type Ticket } from "../../lib/voice";
import { db, leases, limits, spending } from "../../lib/db";
import { COOKIE, newToken } from "../../lib/account/cookie";
import { POST } from "../../app/api/voice/token/route";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await wait(10); expect(ok()).toBe(true); };

/** The pretend Deepgram: what it was sent, and a way to say something. */
let deepgram: WebSocketServer, asked: { url: string; key?: string }[], got: (Buffer | string)[], lines: WebSocket[];
/** Our side's end, as the door gives it. */
let door: WebSocketServer, ticket: Ticket;
const at = (s: WebSocketServer) => `ws://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  deepgram = new WebSocketServer({ port: 0 });
  deepgram.on("connection", (ws, req) => {
    asked.push({ url: req.url!, key: req.headers.authorization });
    lines.push(ws);
    ws.on("message", (data, isBinary) => {
      got.push(isBinary ? Buffer.from(data as Buffer) : String(data));
      if (!isBinary && JSON.parse(String(data)).type === "CloseStream") ws.close();
    });
  });
  door = new WebSocketServer({ port: 0 });
  door.on("connection", (ws) => listen(ws, ticket, (url) => new WebSocket(url.replace("wss://api.deepgram.com", at(deepgram)), { headers: { Authorization: "Token key" } })));
});
afterAll(() => { deepgram.close(); door.close(); });

const normal = { ...listening };
beforeEach(async () => {
  [asked, got, lines] = [[], [], []];
  vi.stubEnv("DEEPGRAM_API_KEY", "key");
  ticket = readTicket(makeTicket({ who: "u_kim", address: null, courseId: null }))!;
  for (const t of [spending, limits, leases]) await db.delete(t);
});
afterEach(() => { Object.assign(listening, normal); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

/** A page: connected, with what it hears and how it was closed. */
async function page(opened = true) {
  const ws = new WebSocket(at(door), ["bearer", "x"]);
  const heard: string[] = [];
  const closed: number[] = [];
  ws.on("message", (d) => heard.push(String(d)));
  ws.on("close", (code) => closed.push(code));
  if (opened) await new Promise((r) => ws.once("open", r));
  return { ws, heard, closed };
}
const second = Buffer.alloc(32_000, 1);

describe("a ticket", () => {
  it("is ours, for one person and half a minute, and can't be changed", () => {
    const t = makeTicket({ who: "u_kim", address: "home", courseId: "c_1" }, 1000);
    expect(readTicket(t, 2000)).toMatchObject({ who: "u_kim", address: "home", courseId: "c_1", until: 31_000 });
    expect(readTicket(t, 31_001)).toBeNull();
    const other = Buffer.from(JSON.stringify({ who: "u_lee", until: 9e15, once: "x" })).toString("base64url");
    for (const bad of [`${other}.${t.split(".")[1]}`, `${t}x`, `${t}.x`, other, "", null]) expect(readTicket(bad, 2000)).toBeNull();
    vi.stubEnv("DEEPGRAM_API_KEY", "another key");
    expect(readTicket(t, 2000)).toBeNull();
  });
  it("comes as a WebSocket's second protocol", () => {
    const t = makeTicket({ who: null, address: null, courseId: null });
    expect(ticketIn(`bearer, ${t}`)?.once).toBe(readTicket(t)!.once);
    for (const no of [t, `basic, ${t}`, "bearer", null]) expect(ticketIn(no)).toBeNull();
  });
});

describe("a connection", () => {
  it("carries sound one way and words the other, unchanged and in order, with our key only on our side", async () => {
    const p = await page();
    p.ws.send(Buffer.from([1, 2])); // before Deepgram's side is there
    p.ws.send(Buffer.from([3, 4]));
    await until(() => got.length === 2);
    expect(got).toEqual([Buffer.from([1, 2]), Buffer.from([3, 4])]);
    expect(asked[0].key).toBe("Token key");
    expect(asked[0].url).toBe(listenUrl([]).replace("wss://api.deepgram.com", ""));
    const words = JSON.stringify({ type: "TurnInfo", event: "Update", transcript: "hello" });
    lines[0].send(words);
    await until(() => p.heard.length === 1);
    expect(p.heard).toEqual([words]);
    p.ws.close();
    await until(() => lines[0].readyState === WebSocket.CLOSED);
  });

  it("lets a page end a sentence and stop, and passes on nothing else it says", async () => {
    const p = await page();
    for (const m of ['{"type":"Configure","model":"dearest"}', "not json", '{"type":"ForceEndTurn","extra":1}', '{"type":"CloseStream"}']) p.ws.send(m);
    await until(() => p.closed.length === 1);
    expect(got).toEqual(['{"type":"ForceEndTurn"}', '{"type":"CloseStream"}']);
    expect(p.closed).toEqual([1000]);
  });

  it("is opened once with each ticket", async () => {
    const a = await page();
    await until(() => asked.length === 1);
    const b = await page();
    await until(() => b.closed.length === 1);
    expect([a.closed, b.closed]).toEqual([[], [4401]]);
    a.ws.close();
  });

  it("is paid for by the minute of sound, also when it's sent faster than it's spoken, and ends when that's used up", async () => {
    vi.stubEnv("LEARNEASE_BUDGET", "person.day=0.024"); // three minutes
    vi.spyOn(console, "error").mockImplementation(() => {});
    const p = await page();
    for (let i = 0; i < 61; i++) p.ws.send(second); // the first minute was paid with the ticket
    await until(() => got.length === 61);
    await wait(50);
    expect((await db.select().from(spending)).find((r) => r.key === "person:u_kim:day")?.amount).toBe(800);
    for (let i = 0; i < 180; i++) p.ws.send(second);
    await until(() => p.closed.length === 1);
    expect((await db.select().from(spending)).find((r) => r.key === "person:u_kim:day")?.amount).toBeLessThanOrEqual(2400);
  });

  it("ends in time, but not in the middle of a sentence", async () => {
    Object.assign(listening, { longestMs: 100, lastMs: 60_000 });
    const p = await page();
    p.ws.send(second);
    await until(() => lines.length === 1);
    lines[0].send('{"type":"TurnInfo","event":"StartOfTurn","transcript":"so"}');
    await wait(300);
    expect(p.closed).toEqual([]);
    lines[0].send('{"type":"TurnInfo","event":"EndOfTurn","transcript":"so what"}');
    await until(() => p.closed.length === 1);
    expect(p.closed).toEqual([1000]);
    expect(p.heard.at(-1)).toContain("so what");
  });

  it("ends when the page is silent, not even sending silence", async () => {
    Object.assign(listening, { silentMs: 150, longestMs: 400 });
    const p = await page();
    await until(() => p.closed.length === 1);
    await until(() => lines.every((l) => l.readyState === WebSocket.CLOSED));
  });
});

describe("asking for a ticket", () => {
  const ask = (cookie = `${COOKIE}=${newToken()}`) => POST(new Request("http://localhost:39111/api/voice/token", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: '{"courseId":null}' }));

  it("gives one that opens our own door, and nothing of Deepgram's", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const pass = await (await ask()).json();
    expect(JSON.stringify(pass)).not.toMatch(/deepgram|key/i);
    expect(pass.expiresIn).toBe(30);
    expect(new URL(pass.url).hostname).toBe("localhost");
    const refused = new WebSocket(pass.url, ["bearer", `${pass.token}x`]);
    expect(await new Promise((r) => refused.once("error", (e) => r(e.message)))).toContain("401");
  });

  it("is for a browser with our cookie, twenty times a minute, and while there's money", async () => {
    expect((await ask("")).status).toBe(401);
    const cookie = `${COOKIE}=${newToken()}`;
    vi.spyOn(console, "log").mockImplementation(() => {});
    const got = [];
    for (let i = 0; i < 21; i++) got.push((await ask(cookie)).status);
    expect([got.filter((s) => s === 200).length, got.at(-1)]).toEqual([20, 429]);
    vi.stubEnv("LEARNEASE_BUDGET", "person.day=0");
    const no = await ask();
    expect(no.status).toBe(429);
    expect(await no.json()).toMatchObject({ error: expect.stringContaining("The lesson still goes on"), opensAt: expect.any(Number) });
  });
});
