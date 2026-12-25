// resolveImage and GET /api/images/:id with a real database in a temp folder and no network: our image service and the web
// search are fakes. The retries and the Idempotency-Key, the limits, asking twice, and who may see a picture.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WidgetSpec } from "@/lib/board/types";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-images-"));
process.env.SHYFAI_API_KEY = "test-key-never-shown";

const { db, images, sessions } = await import("@/lib/db");
const { resolveImage, ImageError } = await import("@/lib/images/resolve");
const { imageDeps } = await import("@/lib/images/service");
const { IMAGE_LIMITS, imageKey } = await import("@/lib/images/store");
const { storage } = await import("@/lib/storage");
const { COOKIE, newToken } = await import("@/lib/account/cookie");
const { personFor } = await import("@/lib/account/people");
const route = await import("@/app/api/images/[id]/route");

const realDeps = { ...imageDeps };
let png: Buffer;
beforeAll(async () => {
  png = await sharp({ create: { width: 160, height: 90, channels: 3, background: "#2a6" } }).png().toBuffer();
});
beforeEach(() => { imageDeps.sleep = async () => {}; });
afterEach(() => { Object.assign(imageDeps, realDeps); });

const session = async (id: string, ownerId: string | null = null) =>
  db.insert(sessions).values({ id, courseId: "c_test", packVersion: 1, createdAt: Date.now(), ownerId }).onConflictDoNothing();

const gen = (prompt: string, title = "A picture"): WidgetSpec => ({
  kind: "image", title, data: { source: "generated", prompt, alt: "What the picture shows.", aspect: "16:9" },
});

interface Call { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | null }

/** Our image service: answers each POST from `answers` in turn, and the result URL with a picture. */
function fakeService(answers: { status: number; body: unknown }[]) {
  const calls: Call[] = [];
  imageDeps.fetch = async (url, init) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ url, method: init?.method ?? "GET", headers, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.startsWith("https://files.example/")) return new Response(new Uint8Array(png), { headers: { "content-type": "image/png" } });
    if (url.includes("/images/tasks/")) return Response.json({ request_id: "req_1", status: "completed", data: [{ url: "https://files.example/1.png" }] });
    const a = answers.shift() ?? { status: 200, body: { request_id: "req_1", status: "completed", data: [{ url: "https://files.example/1.png" }] } };
    return Response.json(a.body, { status: a.status });
  };
  return calls;
}
const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST");

describe("a generated picture", () => {
  beforeAll(() => session("s_gen"));

  it("is made by the newest model at the board's size, downloaded and kept", async () => {
    const calls = fakeService([]);
    const stages: string[] = [];
    const out = await resolveImage(gen("A real photograph of a mangrove's prop roots at low tide."), { sessionId: "s_gen", boardId: "b_1" }, (p) => stages.push(p.stage));
    const data = out.data as { asset: string; width: number; height: number; prompt: string };
    expect(data.asset).toMatch(/^img_[0-9a-z]{12}$/);
    expect([data.width, data.height]).toEqual([160, 90]);
    expect(await storage().stat(imageKey(data.asset))).not.toBeNull();
    expect(stages).toEqual(["generating", "saving"]);
    const [post] = posts(calls);
    expect(post.url).toBe("https://agent3.shyfai.cn/v1/images/generations");
    expect(post.body).toMatchObject({ model: "gpt-image-2.6", size: "1536x864", n: 1, response_format: "url" });
    expect(post.headers.authorization).toBe("Bearer test-key-never-shown");
    // The result URL needs no key, and it is another host.
    expect(calls.find((c) => c.url.startsWith("https://files.example/"))?.headers.authorization).toBeUndefined();
    const row = (await db.select().from(images)).find((r) => r.id === data.asset)!;
    expect(row).toMatchObject({ status: "ready", source: "generated", model: "gpt-image-2.6", sessionId: "s_gen", boardId: "b_1", width: 160, height: 90 });
  });

  it("retries 503 and 488 with the same Idempotency-Key, and polls a task still running", async () => {
    const calls = fakeService([
      { status: 503, body: { error: { message: "busy" } } },
      { status: 488, body: { error: { message: "too many at once" } } },
      { status: 202, body: { request_id: "req_1", status: "processing" } },
    ]);
    await resolveImage(gen("A clean textbook cutaway of the Earth's layers, labelled."), { sessionId: "s_gen", boardId: "b_2" });
    const keys = posts(calls).map((c) => c.headers["idempotency-key"]);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
    expect(calls.some((c) => c.url.endsWith("/images/tasks/req_1"))).toBe(true);
  });

  it("doesn't retry a content-policy refusal, and says so in one line without the key", async () => {
    const calls = fakeService([{ status: 400, body: { error: { message: "Your request was rejected by the safety system", code: "content_policy_violation" } } }]);
    const e = await resolveImage(gen("Something the service will refuse to draw here."), { sessionId: "s_gen", boardId: "b_3" }).catch((x) => x);
    expect(e).toBeInstanceOf(ImageError);
    expect(e.code).toBe("policy");
    expect(e.message).not.toMatch(/test-key/);
    expect(posts(calls)).toHaveLength(1);
  });

  it("asks once more, under a new key, when the service answers 400 with words instead of a picture", async () => {
    // Seen live (Dec 20): the service answered 400 with a chat reply ("I can't make pictures in this chat…"); the same
    // prompt sent again made the picture, twice out of two.
    const calls = fakeService([{ status: 400, body: { error: { message: "我目前无法在此聊天中直接生成图片，但可以帮你整理成提示词。" } } }]);
    const out = await resolveImage(gen("A clean textbook illustration of a robot arm putting a cup on a shelf."), { sessionId: "s_gen", boardId: "b_3b" });
    expect((out.data as { asset: string }).asset).toBeTruthy();
    const keys = posts(calls).map((c) => c.headers["idempotency-key"]);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
  });

  it("gives up after the second 400, and says what the service answered", async () => {
    const calls = fakeService([{ status: 400, body: { error: { message: "bad size" } } }, { status: 400, body: { error: { message: "bad size" } } }]);
    const e = await resolveImage(gen("A picture the service turns down twice."), { sessionId: "s_gen", boardId: "b_3c" }).catch((x) => x);
    expect(e).toMatchObject({ code: "service" });
    expect(e.message).toMatch(/400 bad size/);
    expect(posts(calls)).toHaveLength(2);
  });

  it("is the same picture when asked for again in the same session, at no cost", async () => {
    const spec = gen("A real photograph of the Via di Mercurio in Pompeii, 79 AD.");
    const calls = fakeService([]);
    const [a, b] = await Promise.all([resolveImage(spec, { sessionId: "s_gen", boardId: "b_4" }), resolveImage(spec, { sessionId: "s_gen", boardId: "b_4" })]);
    const c = await resolveImage(spec, { sessionId: "s_gen", boardId: "b_5" });
    expect(posts(calls)).toHaveLength(1);
    expect((a.data as { asset: string }).asset).toBe((b.data as { asset: string }).asset);
    expect((c.data as { asset: string }).asset).toBe((a.data as { asset: string }).asset);
    // Made already: handed back as it is.
    expect(await resolveImage(c, { sessionId: "s_gen", boardId: "b_5" })).toBe(c);
  });

  it("makes again an asset that belongs to another session", async () => {
    await session("s_other");
    fakeService([]);
    const mine = await resolveImage(gen("A picture made in the other session first."), { sessionId: "s_other", boardId: null });
    const calls = fakeService([]);
    const theirs = await resolveImage(mine, { sessionId: "s_gen", boardId: "b_6" });
    expect(posts(calls)).toHaveLength(1);
    expect((theirs.data as { asset: string }).asset).not.toBe((mine.data as { asset: string }).asset);
  });

  it("refuses what isn't an image widget, and a written spec that is wrong", async () => {
    await expect(resolveImage({ kind: "quiz", title: "q", data: {} }, { sessionId: "s_gen", boardId: null })).rejects.toMatchObject({ code: "bad_spec" });
    await expect(resolveImage({ kind: "image", title: "x", data: { source: "web", query: "https://x.example/a.jpg", alt: "abc" } }, { sessionId: "s_gen", boardId: null }))
      .rejects.toMatchObject({ code: "bad_spec" });
  });
});

describe("the limits", () => {
  it(`allows ${IMAGE_LIMITS.generatedPerBoard} generated pictures on a board; failed ones don't count`, async () => {
    await session("s_lim");
    fakeService([{ status: 400, body: { error: { message: "bad size" } } }, { status: 400, body: { error: { message: "bad size" } } }]);
    await expect(resolveImage(gen("This one fails at the service, so it doesn't count."), { sessionId: "s_lim", boardId: "b_lim" })).rejects.toThrow();
    fakeService([]);
    for (let i = 0; i < IMAGE_LIMITS.generatedPerBoard; i++) await resolveImage(gen(`Picture number ${i} on this board, a real one.`), { sessionId: "s_lim", boardId: "b_lim" });
    const calls = fakeService([]);
    const e = await resolveImage(gen("One more than the board allows, never sent."), { sessionId: "s_lim", boardId: "b_lim" }).catch((x) => x);
    expect(e.code).toBe("limit");
    expect(e.message).toMatch(/this board/i);
    expect(posts(calls)).toHaveLength(0);
    // Asking again for one it has is free, even at the limit.
    await expect(resolveImage(gen("Picture number 0 on this board, a real one."), { sessionId: "s_lim", boardId: "b_lim" })).resolves.toBeTruthy();
  });

  it(`allows ${IMAGE_LIMITS.generatedPerSession} generated pictures in a study session`, async () => {
    await session("s_lim2");
    fakeService([]);
    for (let i = 0; i < IMAGE_LIMITS.generatedPerSession; i++) {
      await resolveImage(gen(`Session picture ${i}, spread across boards.`), { sessionId: "s_lim2", boardId: `b_${Math.floor(i / 2)}` });
    }
    const e = await resolveImage(gen("One more than the session allows."), { sessionId: "s_lim2", boardId: "b_new" }).catch((x) => x);
    expect(e.code).toBe("limit");
    expect(e.message).toMatch(/study session/);
  });
});

describe("a web picture", () => {
  const ctx = { sessionId: "s_web", boardId: "b_w" };
  const web = (data: Record<string, unknown>): WidgetSpec => ({ kind: "image", title: "Heart valves", data: { source: "web", alt: "The heart's four valves.", ...data } });
  /** Exa, answering every search with the same pages, and every picture's address. */
  const fakeExa = (results: unknown[]) => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit) => {
      // The pictures it found answer as pictures.
      if (url.toString() !== "https://api.exa.ai/search") return new Response(null, { headers: { "content-type": "image/jpeg" } });
      asked.push(`${url} ${JSON.parse(String(init.body)).query}`);
      return Response.json({ results });
    });
    return asked;
  };
  beforeAll(() => session("s_web"));
  beforeEach(() => { vi.stubEnv("EXA_API_KEY", "exa-test-key"); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("gets the address of what a search found, and its page, and keeps no copy", async () => {
    const asked = fakeExa([{ title: "Heart valves: MedlinePlus Medical Encyclopedia Image", url: "https://medline.example/9380.htm", image: "https://medline.example/share_ency_3.jpg",
      extras: { richImageLinks: [{ url: "https://medline.example/fullsize/9380.jpg", alt: "Heart valves" }] } }]);
    const rows = (await db.select().from(images)).length;
    const stages: string[] = [];
    const out = await resolveImage(web({ query: "heart valves" }), ctx, (p) => stages.push(`${p.source}:${p.stage}`));
    expect(out.data).toEqual({ source: "web", query: "heart valves", alt: "The heart's four valves.", url: "https://medline.example/fullsize/9380.jpg", link: "https://medline.example/9380.htm" });
    expect(stages).toEqual(["web:searching"]);
    expect(asked).toEqual(["https://api.exa.ai/search heart valves"]);
    expect((await db.select().from(images)).length).toBe(rows);
    // The same words again: the same picture, with no search.
    expect((await resolveImage(web({ query: "Heart Valves" }), ctx)).data).toMatchObject({ url: "https://medline.example/fullsize/9380.jpg" });
    expect(asked).toHaveLength(1);
  });

  it("is ready as it is when he gives the address", async () => {
    const asked = fakeExa([]);
    const spec = web({ url: "https://openvla.github.io/static/images/openvla_model.jpg", link: "https://openvla.github.io/" });
    expect(await resolveImage(spec, ctx)).toBe(spec);
    expect(asked).toHaveLength(0);
  });

  it("says what to do when nothing fits, or when there is no key", async () => {
    fakeExa([{ title: "A page", url: "https://a.example/", image: "https://a.example/logo.png" }]);
    await expect(resolveImage(web({ query: "nothing usable here" }), ctx)).rejects.toMatchObject({ code: "no_match", message: expect.stringMatching(/Try other words/) });
    vi.stubEnv("EXA_API_KEY", "");
    await expect(resolveImage(web({ query: "no key on this server" }), ctx)).rejects.toMatchObject({ code: "config" });
  });

  it("searches again for a web picture saved before Dec 20, with its Commons credit", async () => {
    fakeExa([{ title: "Marie Curie", url: "https://a.example/curie", image: "https://a.example/curie-1903.jpg" }]);
    const old = web({ query: "Marie Curie portrait", asset: "img_abcdefghjk12", width: 10, height: 10, credit: { author: "x" } });
    expect((await resolveImage(old, ctx)).data).toMatchObject({ url: "https://a.example/curie-1903.jpg", link: "https://a.example/curie" });
  });
});

describe("GET /api/images/:id", () => {
  const browser = async () => {
    const token = newToken();
    return { token, id: (await personFor(token)).id, req: () => new Request("http://localhost/api/images/x", { headers: { cookie: `${COOKIE}=${token}` } }) };
  };
  const get = (req: Request, id: string) => route.GET(req, { params: Promise.resolve({ id }) });

  it("gives the picture to its session's owner only, and keeps it cached", async () => {
    const ann = await browser(), bob = await browser();
    await session("s_ann", ann.id);
    fakeService([]);
    const out = await resolveImage(gen("Ann's own picture, made on her board."), { sessionId: "s_ann", boardId: "b_ann" });
    const id = (out.data as { asset: string }).asset;

    const mine = await get(ann.req(), id);
    expect(mine.status).toBe(200);
    expect(mine.headers.get("content-type")).toBe("image/webp");
    expect(mine.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect((await mine.arrayBuffer()).byteLength).toBeGreaterThan(0);

    expect((await get(bob.req(), id)).status).toBe(404);
    expect((await get(new Request("http://localhost/api/images/x"), id)).status).toBe(404);
  });

  it("shows the install's own pictures to anyone, as the board routes do", async () => {
    await session("s_install", null);
    fakeService([]);
    const out = await resolveImage(gen("A picture in a session with no owner."), { sessionId: "s_install", boardId: null });
    expect((await get((await browser()).req(), (out.data as { asset: string }).asset)).status).toBe(200);
  });

  it("is a 404 for anything that isn't a ready picture of ours", async () => {
    const who = await browser();
    for (const id of ["img_000000000000", "../learnease.db", "img_x"]) expect((await get(who.req(), id)).status).toBe(404);
  });
});

describe("runImageJob, for the board's job route", () => {
  it("sends progress, the widget and done", async () => {
    const { runImageJob } = await import("@/lib/images/job");
    await session("s_job");
    fakeService([]);
    const sent: { type: string }[] = [];
    const out = await runImageJob("w1", gen("A picture made through the job route."), { sessionId: "s_job", boardId: "b_job" }, (e) => sent.push(e));
    expect(sent.map((e) => e.type)).toEqual(["progress", "widget", "done"]);
    expect((out?.data as { asset: string }).asset).toMatch(/^img_/);
  });

  it("sends failed with his line, never throws", async () => {
    const { runImageJob } = await import("@/lib/images/job");
    fakeService([{ status: 401, body: { error: { message: "bad key" } } }]);
    const sent: { type: string; error?: string }[] = [];
    const out = await runImageJob("w2", gen("A picture the service won't make for us."), { sessionId: "s_job", boardId: "b_job" }, (e) => sent.push(e as { type: string; error?: string }));
    expect(out).toBeNull();
    expect(sent.map((e) => e.type)).toEqual(["progress", "failed", "done"]);
    expect(sent[1].error).toMatch(/can't be made right now.*from the web still work/);
    expect(sent[1].error).not.toMatch(/test-key/);
  });
});
