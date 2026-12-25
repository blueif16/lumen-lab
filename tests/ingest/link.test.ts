// A link a student pastes is opened by our server, from inside our network. It must reach public addresses only: whatever the
// name says, wherever it is sent on to, and however much comes back. Names are looked up and connected here as the test says;
// the checks between the two are the real ones (lib/ingest/browser.ts, fetchPublic).
import type { AddressInfo } from "node:net";
import type { IncomingMessage, RequestOptions, ServerResponse } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ names: {} as Record<string, string[]>, port: 0, connected: [] as string[] }));
vi.mock("node:dns", async (real) => ({
  ...(await real<typeof import("node:dns")>()),
  lookup: (name: string, _o: object, done: (e: Error | null, found?: { address: string; family: number }[]) => void) => {
    const found = net.names[name];
    if (found) done(null, found.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }))); else done(new Error(`ENOTFOUND ${name}`));
  },
}));
// What our lookup lets through is connected to the server below, which plays every address there is.
vi.mock("node:http", async (real) => {
  const http = await real<typeof import("node:http")>();
  const get = (url: URL, options: RequestOptions, then: (res: IncomingMessage) => void) => http.get({
    ...options, host: url.hostname, port: net.port, path: url.pathname, agent: false,
    lookup: (name, o, done) => options.lookup!(name, { ...o, all: true }, (e, found) => {
      if (e) return done(e, "", 4);
      net.connected.push(...(found as { address: string }[]).map((a) => a.address));
      if (o.all) (done as unknown as (e: null, all: object[]) => void)(null, [{ address: "127.0.0.1", family: 4 }]); else done(null, "127.0.0.1", 4);
    }),
  }, then);
  return { ...http, default: { ...http, get } };
});

const { readLink } = await import("../../lib/ingest/material-file");
const { fetchPublic } = await import("../../lib/ingest/browser");
const { createServer } = await vi.importActual<typeof import("node:http")>("node:http");

const PAGE = `<!doctype html><title>Tides</title><article><h1>Tides</h1><p>${"The Moon pulls the water on the near side. ".repeat(8)}</p></article>`;
const asked: string[] = [];
let sentMb = 0;
const answers: Record<string, (res: ServerResponse) => void> = {
  "/page": (res) => res.writeHead(200, { "content-type": "text/html" }).end(PAGE),
  "/endless": (res) => {
    res.writeHead(200, { "content-type": "application/pdf" });
    const mb = Buffer.alloc(1024 * 1024, "%PDF-");
    const more = () => { while (!res.destroyed && sentMb < 500) { sentMb++; if (!res.write(mb)) return void res.once("drain", more); } };
    more();
  },
  // Nothing in the page says what its letters are in, only the server does. "Луна" in Windows' Cyrillic.
  "/letters": (res) => res.writeHead(200, { "content-type": "text/html; charset=windows-1251" }).end(Buffer.concat([Buffer.from("<title>"), Buffer.from([0xcb, 0xf3, 0xed, 0xe0]), Buffer.from(`</title>${PAGE.slice(PAGE.indexOf("<article"))}`.replace("<h1>Tides</h1>", ""))])),
  "/never": (res) => { res.writeHead(200, { "content-type": "text/plain" }); res.write("One moment"); },
};
const server = createServer((req, res) => {
  asked.push(`${req.headers.host!.split(":")[0]} ${req.url}`);
  const to = /^\/to\/(.+)$/.exec(req.url!)?.[1];
  if (to) return void res.writeHead(302, { location: decodeURIComponent(to) }).end();
  (answers[req.url!] ?? ((r: ServerResponse) => r.writeHead(404).end()))(res);
});
beforeAll(async () => { await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); net.port = (server.address() as AddressInfo).port; });
afterAll(() => { server.closeAllConnections(); server.close(); });
beforeEach(() => {
  net.names = { "public.test": ["93.184.216.34"], "inside.test": ["10.0.0.5"], "six.test": ["fd00::5"], "both.test": ["169.254.169.254", "93.184.216.34"] };
  [net.connected, asked.length] = [[], 0];
});
const open = (url: string) => readLink(new URL(url));
const to = (url: string) => `http://public.test/to/${encodeURIComponent(url)}`;

describe("a link a student pastes", () => {
  it("is opened, and followed where it leads", async () => {
    expect(await open("http://public.test/page")).toMatchObject({ form: "web", doc: { title: "Tides" }, link: "http://public.test/page" });
    expect(await open(to("http://public.test/page"))).toMatchObject({ doc: { title: "Tides" } });
    expect(net.connected).toEqual(Array(3).fill("93.184.216.34"));
  });

  it("is read in the letters its server names", async () => {
    expect((await open("http://public.test/letters")).doc.title).toBe("Луна");
  });

  it("never reaches a private address, by its number or behind a name", async () => {
    for (const url of ["http://127.0.0.1/page", "http://2130706433/page", "http://0x7f.1/page", "http://[::1]/page", "http://[::ffff:10.0.0.5]/page", "http://169.254.169.254/latest/meta-data"]) await expect(open(url), url).rejects.toThrow("not a public address");
    for (const url of ["http://inside.test/page", "http://six.test/page"]) await expect(open(url), url).rejects.toThrow("isn't a public address");
    expect(asked).toEqual([]);
    // Of a name that has both, only the public one is tried.
    await open("http://both.test/page");
    expect(net.connected).toEqual(["93.184.216.34"]);
  });

  it("isn't followed into our own network, to a file, or round in circles", async () => {
    for (const inside of ["http://10.0.0.5/page", "http://127.0.0.1:3111/api/telemetry.jsonl", "http://inside.test/page", "http://[fd00::5]/page"]) await expect(open(to(inside)), inside).rejects.toThrow(/public address/);
    await expect(open(to("file:///etc/passwd"))).rejects.toThrow("not a web address");
    expect(asked.every((a) => a.startsWith("public.test /to/"))).toBe(true);
    net.names["loop.test"] = ["93.184.216.34"];
    answers["/loop"] = (res) => res.writeHead(302, { location: "/loop" }).end();
    asked.length = 0;
    await expect(open("http://loop.test/loop")).rejects.toThrow("too many redirects");
    expect(asked).toHaveLength(4);
  });

  it("is given up when more comes than we read, without taking it all in first", async () => {
    await expect(open("http://public.test/endless")).rejects.toThrow("too large");
    expect(sentMb).toBeLessThan(100);
  });

  it("is given up when nothing more comes", async () => {
    const t0 = Date.now();
    await expect(fetchPublic(new URL("http://public.test/never"), { ms: 300 })).rejects.toThrow();
    expect(Date.now() - t0).toBeLessThan(3_000);
  });
});
