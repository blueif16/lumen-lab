// The page of what they saved: a sheet for each thing, and one way to open it.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { SavedThing } from "../../lib/widgets/saved";

const write = (kind: "text" | "formula", text: string): SavedThing => ({ type: "write", kind, text });
const saved = [
  { id: "w_1", kind: "text", title: "More on this", createdAt: 0, thing: write("text", "More on this at https://example.org/tides and [here](https://example.org).") },
  { id: "w_2", kind: "formula", title: "a/b", createdAt: 0, thing: write("formula", "\\frac{a}{b}") },
];
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => "/library" }));
vi.mock("@/components/front/font", () => ({ front: { variable: "", className: "" } })); // Next makes the font when it builds.
vi.mock("@/lib/account", () => ({ currentUser: async () => null }));
vi.mock("@/lib/timing", () => ({ timedPage: async () => {} }));
vi.mock("@/lib/widgets/library", () => ({ listSavedThings: async () => saved }));
const { default: Library } = await import("../../app/library/page");

it("a text with links in it stands beside the way that opens it, so there is never a link in a link", async () => {
  const html = renderToStaticMarkup(await Library());
  const list = html.slice(html.indexOf("data-library"));
  expect(list).toContain('href="/library/w_1"');
  expect(list).toContain('href="https://example.org/tides"');
  let open = 0;
  for (const [tag] of list.matchAll(/<a[\s>]|<\/a>/g)) { open += tag === "</a>" ? -1 : 1; expect(open).toBeLessThan(2); }
});

it("the way says what it opens", async () => {
  const html = renderToStaticMarkup(await Library());
  expect(html).toContain('aria-label="Formula: a/b"');
});
