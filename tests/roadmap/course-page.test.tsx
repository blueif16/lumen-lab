// What a course's page says of the material it was made from: how much of it was read, which pages weren't, and what it was.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Plan } from "../../components/course/words";
import { copy } from "../../lib/copy";
import { readingOf } from "../../lib/passages/reading";
import { NONE } from "../../lib/progress";
import { givenAs, type DocumentInfo } from "../../lib/roadmap/source";
import type { CourseMap } from "../../lib/roadmap/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => "/courses/c_1" }));
const { CourseView } = await import("../../components/course/CourseView");

const course = { id: "c_1", title: "Tides", createdAt: "", latestPackVersion: 0, catalog: null };
const unit = { n: 1, title: "Two bulges", about: "About.", sections: ["A", "B"], status: "planned" as const, opensAt: null, slideIds: [] };
const show = (map: Partial<CourseMap>, why: Plan["why"] = null) => renderToStaticMarkup(createElement(CourseView, {
  me: null, initial: { course, slides: [], ready: false } as never, progress: NONE, subject: null, fill: "#fff",
  plan: { map: { courseId: "c_1", topic: "tides.pdf", status: "ready", units: [unit], sources: [{ title: "Tides", url: "" }], createdAt: 0, ...map }, why },
})).replace(/<[^>]+>/g, "\n").replace(/&#x27;/g, "'").replace(/\n+/g, "\n");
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
