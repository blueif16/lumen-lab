import { afterEach, describe, expect, it, vi } from "vitest";
import { copy } from "../../lib/copy";
import { beginTour } from "../../lib/tour/begin";

const HEART = { id: "c_heart", title: "The heart and circulation", catalog: "heart" };
/** The server, as far as a tour asks it: what each address answers, and what was sent there. */
function server(answers: Record<string, () => Response>) {
  const sent: { url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") sent.push({ url, body: JSON.parse(String(init.body)) });
    return answers[url]?.() ?? new Response(null, { status: 404 });
  });
  return sent;
}
const all = {
  "/api/courses": () => Response.json([HEART]),
  "/api/courses/c_heart": () => Response.json({ ready: true }),
  "/api/sessions": () => Response.json({ id: "s_1" }),
  "/api/sessions/s_1/tour-board": () => Response.json({}),
};
afterEach(() => vi.unstubAllGlobals());

describe("beginning a tour", () => {
  it("makes a session that is marked as the tour's", async () => {
    const sent = server(all);
    expect(await beginTour(() => {})).toEqual({ sessionId: "s_1" });
    expect(sent.find((s) => s.url === "/api/sessions")?.body).toEqual({ courseId: "c_heart", tour: true });
  });

  it("passes on what the server says when nothing new fits today, and doesn't offer to try again", async () => {
    const said = "That was a lot for today. You can start something new in 7 hours.";
    server({ ...all, "/api/sessions": () => Response.json({ error: said, opensAt: 1 }, { status: 429 }) });
    expect(await beginTour(() => {})).toEqual({ problem: said, again: false });
  });

  it("can be tried again after anything else that went wrong", async () => {
    server({ ...all, "/api/sessions": () => new Response(null, { status: 500 }) });
    expect(await beginTour(() => {})).toEqual({ problem: copy.tour.startFailed, again: true });
  });

  it("runs without its board, and says so when this install has no heart course", async () => {
    server({ ...all, "/api/sessions/s_1/tour-board": () => new Response(null, { status: 500 }) });
    expect(await beginTour(() => {})).toEqual({ sessionId: "s_1" });
    server({ "/api/courses": () => Response.json([]) });
    expect(await beginTour(() => {})).toEqual({ problem: copy.tour.noSample, again: false });
  });
});
