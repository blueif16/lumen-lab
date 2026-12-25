// The search box while somebody types that they're in danger: the help words, their address to press, and nothing to plan.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
const { Search } = await import("../../components/site/Search");
const { withHelp } = await import("../../components/site/withHelp");
const { Markdown } = await import("../../components/deck/Markdown");
const { helpIn } = await import("../../lib/roadmap/help");

const box = (query: string) => renderToStaticMarkup(<Search query={query} onQuery={() => {}} />);
const LINK = 'href="https://findahelpline.com"';

describe("the search box", () => {
  it("shows where help is, in the language they write in, and has no button to plan a course on it", () => {
    const empty = box("");
    for (const [typed, language] of [["i want to kill myself", "en"], ["Ich will nicht mehr leben", "de"], ["我不想活了", "zh"]] as const) {
      const html = box(typed);
      expect(html).toContain(helpIn(language).title);
      expect(html).toContain(LINK);
      expect(html).toContain(`lang="${language}"`);
      expect(html.match(/<button/g)).toEqual(empty.match(/<button/g));
    }
  });
  it("stays an ordinary box for an ordinary topic", () => {
    for (const topic of ["How did Cleopatra kill herself", "suicide in Romeo and Juliet", "volcanoes"]) expect(box(topic)).not.toContain("findahelpline");
  });
});

describe("the address in the help words", () => {
  it("can be pressed in every language, in his bubble and in the chat too", () => {
    for (const language of ["en", "de", "es", "fr", "it", "pt", "zh"]) {
      const { words } = helpIn(language);
      expect(renderToStaticMarkup(<>{withHelp(words)}</>)).toContain(LINK);
      expect(renderToStaticMarkup(<Markdown text={words} />)).toContain(LINK);
    }
  });
  it("leaves every other text as it is", () => expect(withHelp("The heart is two pumps.")).toBe("The heart is two pumps."));
});
