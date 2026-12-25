// ImageWidget's markup in each state, rendered on the server: building, made (a web picture from its address, with its
// source), and failed.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ImageWidget } from "@/components/widget/ImageWidget";
import type { WidgetSpec } from "@/lib/board/types";
import { DEFAULT_TOKENS } from "@/lib/types";

/** What is drawn, without the places where a long address may break. */
const html = (spec: WidgetSpec) =>
  renderToStaticMarkup(<ImageWidget spec={spec} id="w1" tokens={DEFAULT_TOKENS} interactive chrome onEvent={() => {}} onSave={() => {}} onFocus={() => {}} />).replaceAll("<wbr/>", "");

describe("ImageWidget", () => {
  it("shows it is being made or found until it has its asset, with no picture yet", () => {
    const g = html({ kind: "image", title: "Inside the Earth", data: { source: "generated", prompt: "A clean textbook cutaway of the Earth.", alt: "The Earth's layers.", aspect: "1:1" } });
    expect(g).toContain("Making the picture");
    expect(g).not.toContain("<img");
    expect(html({ kind: "image", title: "Curie", data: { source: "web", query: "Marie Curie", alt: "Marie Curie." } })).toContain("Finding a picture");
  });

  it("shows a web picture from its own address, sending no referrer, with its page as the source", () => {
    const out = html({ kind: "image", title: "OpenVLA", data: {
      source: "web", url: "https://openvla.github.io/static/images/openvla_model.jpg", link: "https://www.openvla.github.io/paper", alt: "OpenVLA's architecture.",
    } });
    expect(out).toContain('src="https://openvla.github.io/static/images/openvla_model.jpg"');
    expect(out).toContain('referrerPolicy="no-referrer"');
    expect(out).toContain('alt="OpenVLA&#x27;s architecture."');
    expect(out).toMatch(/Source: <a href="https:\/\/www.openvla.github.io\/paper"[^>]*>openvla.github.io<\/a>/);
    expect(out).not.toContain("<iframe");
  });

  it("names the picture's own host when there is no page", () => {
    const out = html({ kind: "image", title: "Hubble", data: { source: "web", url: "https://upload.wikimedia.org/a/HST-SM4.jpeg", alt: "Hubble." } });
    expect(out).toMatch(/Source: <a href="https:\/\/upload.wikimedia.org\/a\/HST-SM4.jpeg"[^>]*>upload.wikimedia.org<\/a>/);
  });

  it("shows a generated picture from our own route", () => {
    const out = html({ kind: "image", title: "Roots", data: { source: "generated", prompt: "A real photograph of mangrove roots.", alt: "Roots.", aspect: "16:9", asset: "img_abcdefghjk12", width: 1536, height: 864 } });
    expect(out).toContain('src="/api/images/img_abcdefghjk12"');
    expect(out).not.toContain("referrerPolicy");
  });

  it("says a generated picture is generated", () => {
    const out = html({ kind: "image", title: "Roots", data: { source: "generated", prompt: "A real photograph of mangrove roots.", alt: "Roots.", aspect: "16:9", asset: "img_abcdefghjk12", width: 1536, height: 864 } });
    expect(out).toContain("Generated picture");
  });

  it("never shows a spec that is wrong", () => {
    const out = html({ kind: "image", title: "Bad", data: { source: "web", url: "javascript:alert(1)", alt: "A bad one." } });
    expect(out).toContain("This picture didn&#x27;t come out.");
    expect(out).not.toContain("<img");
  });
});
