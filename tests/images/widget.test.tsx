// ImageWidget's markup in each state, rendered on the server: building, made (with the credit for a web picture), and failed.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ImageWidget } from "@/components/widget/ImageWidget";
import type { WidgetSpec } from "@/lib/board/types";
import { DEFAULT_TOKENS } from "@/lib/types";

const html = (spec: WidgetSpec) =>
  renderToStaticMarkup(<ImageWidget spec={spec} id="w1" tokens={DEFAULT_TOKENS} interactive chrome onEvent={() => {}} onSave={() => {}} onFocus={() => {}} />);
const credit = { author: "Nobel foundation", licence: "Public domain", licenceUrl: null, page: "https://commons.wikimedia.org/wiki/File:Marie_Curie_1903.jpg", file: "Marie Curie 1903.jpg" };

describe("ImageWidget", () => {
  it("shows it is being made or found until it has its asset, with no picture yet", () => {
    const g = html({ kind: "image", title: "Inside the Earth", data: { source: "generated", prompt: "A clean textbook cutaway of the Earth.", alt: "The Earth's layers.", aspect: "1:1" } });
    expect(g).toContain("Making the picture");
    expect(g).not.toContain("<img");
    expect(html({ kind: "image", title: "Curie", data: { source: "web", query: "Marie Curie", alt: "Marie Curie." } })).toContain("Finding a picture");
  });

  it("shows a made web picture from our own route, with its alt and its credit", () => {
    const out = html({ kind: "image", title: "Marie Curie", data: { source: "web", query: "Marie Curie", alt: "Marie Curie in 1903.", asset: "img_abcdefghjk12", width: 1358, height: 1683, credit } });
    expect(out).toContain('src="/api/images/img_abcdefghjk12"');
    expect(out).toContain('alt="Marie Curie in 1903."');
    expect(out).toContain("Nobel foundation");
    expect(out).toContain('href="https://commons.wikimedia.org/wiki/File:Marie_Curie_1903.jpg"');
    expect(out).not.toContain("<iframe");
  });

  it("says a generated picture is generated", () => {
    const out = html({ kind: "image", title: "Roots", data: { source: "generated", prompt: "A real photograph of mangrove roots.", alt: "Roots.", aspect: "16:9", asset: "img_abcdefghjk12", width: 1536, height: 864 } });
    expect(out).toContain("Generated picture");
  });

  it("never shows a spec that is wrong", () => {
    const out = html({ kind: "image", title: "Bad", data: { source: "web", query: "https://example.com/x.jpg", alt: "x" } });
    expect(out).toContain("This picture didn&#x27;t come out.");
    expect(out).not.toContain("<img");
  });
});
