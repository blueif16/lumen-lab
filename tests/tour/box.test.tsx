import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {} }) }));
const { LessonBox } = await import("../../components/front/LessonBox");

describe("the box on the front page, before anybody presses it", () => {
  it("is a picture: no page inside it that could make a lesson, and no key named that nobody listens to", () => {
    const html = renderToStaticMarkup(<LessonBox />);
    expect(html).toContain("/front/lesson.webp");
    expect(html).not.toContain("<iframe");
    expect(html).not.toMatch(/tour-key|keycap/);
  });
});
