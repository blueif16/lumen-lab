// A course's page: where they are and what comes next, what it says of the material it was made from (how much of it was read,
// which pages weren't, and what it was), and what stands at a button that failed.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { makeUnit, planMap } from "../../components/site/api";
import { newsOf, unitState } from "../../components/course/next";
import { HELP_AT, words as own, type Plan } from "../../components/course/words";
import { api, fitted, whyNot } from "../../components/course/ui";
import { sendCourseFiles } from "../../lib/client/uploads";
import { copy } from "../../lib/copy";
import { readingOf } from "../../lib/passages/reading";
import { NONE } from "../../lib/progress";
import { helpIn } from "../../lib/roadmap/help";
import { givenAs, type DocumentInfo } from "../../lib/roadmap/source";
import type { CourseMap } from "../../lib/roadmap/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => "/courses/c_1" }));
// Next makes the font when it builds.
vi.mock("@/components/front/font", () => ({ front: { variable: "" } }));
const { CourseView } = await import("../../components/course/CourseView");
const { stillOf } = await import("../../components/site/Pictures");
const { CourseTile } = await import("../../components/site/CourseTile");

const course = { id: "c_1", title: "Tides", createdAt: "", latestPackVersion: 0, catalog: null };
const unit = { n: 1, title: "Two bulges", about: "About.", sections: ["A", "B"], status: "planned" as const, opensAt: null, slideIds: [] };
type Props = Parameters<typeof CourseView>[0];
const page = (props: Partial<Props>) => renderToStaticMarkup(createElement(CourseView, {
  me: null, initial: { course, slides: [], ready: false } as never, progress: NONE, subject: null, fill: "#fff", plan: { map: null, why: null }, asOf: 0, ...props,
}));
const planned = (map: Partial<CourseMap>, why: Plan["why"] = null): Plan => ({ map: { courseId: "c_1", topic: "tides.pdf", status: "ready", units: [unit], sources: [{ title: "Tides", url: "" }], createdAt: 0, ...map }, why });
const show = (map: Partial<CourseMap>, why: Plan["why"] = null) => page({ plan: planned(map, why) }).replace(/<[^>]+>/g, "\n").replace(/&#x27;/g, "'").replace(/\n+/g, "\n");
const doc = (more: Partial<DocumentInfo>): DocumentInfo => ({ kind: "pdf", form: "pdf", pages: 12, read: 12, pictures: [], chars: 100, kept: 100, courseId: "c_1", ...more });

describe("the page of a course made from their own document", () => {
  it("says which pages weren't read, and says it at the top too", () => {
    const text = show({ from: "pdf", reading: readingOf(doc({ look: [{ page: 4, why: "scan", bare: true, tries: 2 }, { page: 5, why: "scan", bare: true, tries: 2 }] })) });
    expect(text.match(/We read 10 of its 12 pages\./g)).toHaveLength(2);
    expect(text).toContain(copy.course.whatIsMissing);
    expect(text).toContain("Pages 4–5 are pictures, and we couldn't read what is on them.");
    expect(text).toContain("Made from your PDF “tides.pdf”.");
  });

  it("says once that all of it was read when nothing is missing, and nothing for a course on a topic", () => {
    const text = show({ from: "pdf", reading: readingOf(doc({})) });
    expect(text.match(/We read all 12 pages\./g)).toHaveLength(1);
    expect(text).not.toContain(copy.course.whatIsMissing);
    expect(show({ topic: "tides" })).not.toContain(copy.course.whatWeRead);
  });

  it("names what they gave us as what it was", () => {
    const text = { kind: "text", pages: null, read: null } as const;
    expect([doc({}), doc({ form: undefined }), doc({ ...text, form: "docx", asFile: true }), doc({ ...text, form: "web", asFile: true }), doc({ ...text, form: "markdown", asFile: true }), doc({ ...text, form: "text", asFile: true }), doc({ ...text, form: "text" }), doc({ ...text, form: undefined }), doc({ link: "https://example.org/a.pdf" })].map(givenAs))
      .toEqual(["pdf", "pdf", "docx", "web", "file", "file", "text", "text", "link"]);
    expect(show({ from: "link", topic: "https://example.org/tides" })).toContain("Made from the page behind your link, https://example.org/tides");
    expect(show({ from: "text", topic: "Tides" })).toContain("Made from the text you pasted.");
  });
});

describe("the first look at a course", () => {
  const slides = (...ids: string[]) => ({ course, slides: ids.map((id, i) => ({ id, title: id, order: i + 1, status: "ready" })), ready: true }) as never;
  const made = (n: number, ...slideIds: string[]) => ({ ...unit, n, status: "ready" as const, slideIds });
  const head = (html: string) => html.slice(html.indexOf("<header class=\"c-head"), html.lastIndexOf("</header>"));
  const words = (html: string) => html.replace(/<[^>]+>/g, "\n").replace(/&#x27;/g, "'").split("\n").filter(Boolean);
  /** From the course's name on: the card to log in has a big button too. */
  const big = (html: string) => [...html.slice(html.indexOf("<header class=\"c-head")).matchAll(/<button[^>]*c-go c-go-big[^>]*>([^<]*)/g)].map((m) => m[1]);
  /** How often the yellow tick stands on the page. */
  const ticks = (html: string) => html.split("bg-byrne-yellow").length - 1;

  it("says where they are and has the one big button for what comes next, in the head", () => {
    const html = page({ plan: planned({ units: [made(1, "a", "b"), { ...unit, n: 2 }] }), initial: slides("a", "b") });
    expect(words(head(html))).toEqual(expect.arrayContaining(["Unit 1 is ready for you.", "Study unit 1"]));
    expect([big(html), big(head(html))]).toEqual([["Study unit 1"], ["Study unit 1"]]);
    const no = head(page({ plan: planned({ units: [{ ...unit, status: "failed", error: "The service is away." }, { ...unit, n: 2 }] }) }));
    expect(big(no)).toEqual([copy.course.tryAgain]);
    // Why it couldn't be made stands there too, and once on the page.
    expect(words(no)).toContain("Unit 1 couldn't be made. The service is away.");
  });

  it("a unit that is only made has no tick and no piece of the full line, and gets both when it's finished", () => {
    const plan = planned({ units: [made(1, "a", "b"), made(2, "c")] }), initial = slides("a", "b", "c");
    const fresh = page({ plan, initial });
    expect([ticks(fresh), fresh.includes("var(--line,var(--color-byrne-blue))]")]).toEqual([0, false]);
    // Two slides, their unit, and nothing for the other unit.
    const done = page({ plan, initial, progress: { ...NONE, done: ["a", "b"], at: { slideId: "b", sessionId: "s" }, lastAt: 1 } });
    expect(ticks(done)).toBe(3);
    expect(words(done)).toEqual(expect.arrayContaining(["Look at unit 1 again", "2 of 2 slides finished", "Unit 2 is ready for you."]));
  });

  it("mentions the questions that wait, in the words of the card, for units and for slides", () => {
    const progress = { ...NONE, done: ["a"], started: ["b"], at: { slideId: "b", sessionId: "s" }, lastAt: 1, due: 2 };
    expect(words(page({ plan: planned({ units: [made(1, "a", "b")] }), initial: slides("a", "b"), progress }))).toContain("Unit 1: 1 of 2 slides finished, and 2 questions from last time are waiting.");
    expect(words(page({ initial: slides("a", "b"), progress }))).toContain("You've finished 1 of 2 slides, and 2 questions from last time are waiting.");
  });

  it("offers to look again at slides they have finished, and to go on while a question waits or a slide is left", () => {
    const button = (progress: Partial<typeof NONE>) => big(page({ initial: slides("a", "b"), progress: { ...NONE, at: { slideId: "b", sessionId: "s" }, lastAt: 1, ...progress } }));
    expect([button({ done: ["a", "b"] }), button({ done: ["a", "b"], due: 1 }), button({ done: ["a"] })]).toEqual([[copy.course.lookAgain], [copy.course.keepStudying], [copy.course.keepStudying]]);
  });

  it("says what the course is about when that is known, and which language its words are in", () => {
    expect(words(head(page({ initial: slides("a"), about: "What a VLA is." })))).toContain("What a VLA is.");
    expect(page({ plan: planned({ language: "de" }) })).toMatch(/<h3 lang="de"/);
  });

  it("offers another name and deleting only to the person who made it", () => {
    expect(page({ initial: slides("a"), mine: true })).toContain(own.own.takes);
    const ours = page({ initial: slides("a"), catalog: "heart" });
    for (const never of [own.own.takes, own.own.more]) expect(ours).not.toContain(never);
  });

  it("has nothing to press while none of the slides could be read", () => {
    const html = page({ initial: { course, slides: [{ id: "a", title: "", order: 1, status: "failed" }], ready: false } as never });
    expect(words(head(html))).toEqual(expect.arrayContaining(["None of the slides could be read."]));
    expect(big(html)).toEqual([]);
  });
});

describe("a slide's picture", () => {
  it("is asked for as soon as the slide is read, also on a page that was open before", () => {
    expect(stillOf(null, null)).toBe("none");
    expect(stillOf("sl_1", null)).toBe("loading");
    expect(stillOf("sl_1", { id: "sl_1", state: "shown" })).toBe("shown");
    expect(stillOf("sl_2", { id: "sl_1", state: "none" })).toBe("loading");
  });
});

describe("a heading that is long", () => {
  const longest = (t: string) => Number((fitted(t).style as Record<string, unknown>)["--longest"]);
  it("goes by its longest word, and text without spaces is no long word", () => {
    expect(longest("Die Donaudampfschifffahrtsgesellschaft und ihre Geschichte")).toBe(longest("Donaudampfschifffahrtsgesellschaft"));
    expect(longest("为什么海水每天涨落两次而不是一次呢请你想一想")).toBe(1);
    expect(["Die Donaudampfschifffahrtsgesellschaft und ihre Geschichte", "How rain forms", "为什么海水每天涨落两次而不是一次呢请你想一想"].map((t) => fitted(t)["data-long"] ?? false)).toEqual([true, false, false]);
  });
  // Measured in a browser, at 18 px in the bold type of a card, in halves of the type's size.
  it.each([["Thermodynamics", 16.4], ["Macroeconomics", 16.6], ["Electromagnetism", 17], ["Rechtswissenschaft", 18.9], ["Volkswirtschaftslehre", 20.2], ["Unternehmensbewertung", 23.9], ["Commonwealth", 14.6], ["HOMOGENEOUS", 15.4]])(
    "%s gets the room it really takes, so it isn't divided where it would fit a little smaller", (word, takes) => {
      expect(longest(word)).toBeGreaterThanOrEqual(takes);
      expect(longest(word)).toBeLessThan(takes * 1.1);
    });
  it("is counted as a whole too, so that a long name leaves the button in the window, and a Chinese letter is as wide as two", () => {
    const letters = (t: string) => (fitted(t).style as Record<string, number>)["--letters"];
    expect([letters("How rain forms"), letters("茶叶之路"), letters("")]).toEqual([14, 8, 1]);
  });
});

describe("the card under the search box", () => {
  const slides = [{ id: "a", title: "Light", status: "ready" as const }, { id: "b", title: "Sugar", status: "ready" as const }];
  const progress = { ...NONE, at: { slideId: "b", sessionId: "s_1" }, lastAt: 1 };
  /** Its card and its own page, from the same facts. */
  const both = (more: Partial<CourseMap> | null, studied: Partial<typeof NONE>) => {
    const plan = more ? planned(more) : { map: null, why: null }, at = { ...progress, ...studied };
    const states = plan.map?.units.map((u) => ({ n: u.n, title: u.title, here: false, state: unitState(u, slides, at) })) ?? null;
    const card = { ...newsOf({ ...plan, slides, reading: false, progress: at, due: 0 }, 0), cover: null, units: states };
    const item = { id: "c_1", title: "Photosynthesis", subject: null, catalog: null, slides, progress: at };
    return { tile: renderToStaticMarkup(createElement(CourseTile, { item, card, wide: true })), page: page({ plan, progress: at, initial: { course, slides, ready: true } as never }), card };
  };
  const one = { ...unit, status: "ready" as const, slideIds: ["a", "b"] };
  it.each<[string, Partial<CourseMap> | null, Partial<typeof NONE>, string]>([
    ["is in the middle of a unit", { units: [one, { ...unit, n: 2 }] }, { done: ["a"], started: ["b"] }, "/learn/s_1?unit=1"],
    ["has finished a unit, and the next one is there", { units: [one, { ...one, n: 2, slideIds: [] }] }, { done: ["a", "b"] }, "/learn/s_1?unit=2"],
    ["has finished the units there are", { units: [one, { ...unit, n: 2, opensAt: 3600_000 }] }, { done: ["a", "b"] }, "/learn/s_1?unit=1"],
    ["is in the middle of their own slides", null, { done: ["a"] }, "/learn/s_1"],
    ["is through with their own slides", null, { done: ["a", "b"] }, "/learn/s_1"],
  ])("says and offers what the course's own page does to somebody who %s", (_, units, studied, href) => {
    const { tile, page, card } = both(units, studied);
    expect(tile).toContain(card.line.replace(/'/g, "&#x27;"));
    expect(page).toContain(`${card.line.replace(/'/g, "&#x27;")}.`);
    expect(tile).toContain(`href="${href}"`);
    for (const html of [tile, page]) expect(html).toContain(`>${card.main!.label}<`);
  });
  it("makes the next unit when that is what comes next, and doesn't say that they stopped somewhere", () => {
    const { tile, card } = both({ units: [one, { ...unit, n: 2 }] }, { done: ["a", "b"] });
    expect(card.main).toEqual({ does: "make", unit: 2, label: copy.course.make(2) });
    expect(tile).toMatch(/<button[^>]*>Make unit 2<\/button>/);
    expect(tile).not.toContain("/learn/");
    for (const never of [copy.collection.pickUp, copy.collection.stoppedAt("Sugar")]) expect(tile).not.toContain(never);
    expect(both(null, { done: ["a"] }).tile).toContain(copy.collection.stoppedAt("Sugar"));
  });
});

describe("a course by somebody who may be in danger", () => {
  it("shows where help is as a link when they wrote that somebody may be in danger, and nothing to plan again", () => {
    const text = show({ status: "failed", topic: "How to get help", units: [], error: "x" }, { fault: "danger", error: helpIn("en").words, topic: null });
    expect(text).toContain(`\n${HELP_AT}\n`);
    for (const never of [own.again, copy.course.asked("How to get help")]) expect(text).not.toContain(never);
    for (const language of ["en", "de", "es", "fr", "it", "pt", "zh"]) expect(helpIn(language).words, language).toContain(HELP_AT);
  });
});

describe("what stands at a button that failed", () => {
  it("is the server's reason, the internet when nothing came back, else the ordinary words", async () => {
    const no = async (answer: () => Promise<Response>) => { vi.stubGlobal("fetch", answer); return api("/x").then(() => "", (e: unknown) => whyNot(e, "Ordinary.")); };
    expect(await no(async () => Response.json({ error: "Tomorrow again." }, { status: 429 }))).toBe("Tomorrow again.");
    expect(await no(async () => new Response("<html>", { status: 500 }))).toBe("Ordinary.");
    expect(await no(async () => { throw new TypeError("Failed to fetch"); })).toBe(own.notSent);
    vi.unstubAllGlobals();
  });

  it("is the internet too when none of the files got through to the bucket, and not when one was refused", async () => {
    const files = [new File(["a"], "a.html"), new File(["b"], "b.html")];
    const send = (put: (url: string) => Promise<Response>) => {
      vi.stubGlobal("fetch", async (url: string) => (url.endsWith("/sign") ? Response.json({ uploads: files.map((f, i) => ({ i, name: f.name, path: f.name, url: `put:${i}` })), skipped: [] }) : put(url)));
      return sendCourseFiles("c_1", files).then(async (r) => `${r.status} ${(await r.json()).skipped}`, (e: unknown) => whyNot(e, "Ordinary."));
    };
    const lost = () => Promise.reject(new TypeError("Failed to fetch"));
    expect(await send(lost)).toBe(own.notSent);
    expect(await send((url) => (url === "put:0" ? Promise.resolve(new Response("", { status: 403 })) : lost()))).toBe("415 a.html,b.html");
    vi.unstubAllGlobals();
  });
});

describe("something they can't have now", () => {
  const answers = (status: number, body: string) => vi.stubGlobal("fetch", async () => new Response(body, { status }));
  it("is told in the server's own words, and never as a number", async () => {
    const used = "You've used up your day. New lessons start again in 5 hours.";
    answers(429, JSON.stringify({ error: used, opensAt: 1 }));
    expect([await makeUnit("c_1", 2), await planMap("tides")]).toEqual([{ ok: false, error: used }, { ok: false, error: used }]);
    answers(500, "<html>Internal Server Error</html>");
    expect(await planMap("tides")).toEqual({ ok: false, error: null });
    vi.unstubAllGlobals();
  });
});
