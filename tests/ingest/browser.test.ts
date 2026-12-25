// The serverless Chromium (lib/ingest/browser.ts) and what it needs. The whole import suite runs on that build with
// SERVERLESS_CHROMIUM=1 (it downloads the build into the temp folder once, about 75 MB).
import "./setup";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import { CHROMIUM_PACK_URL, launchBrowser } from "../../lib/ingest/browser";
import { FALLBACK_FONTS, fallbackFontFiles } from "../../lib/ingest/fonts";
import { FILES } from "../../lib/ingest/page-pictures";
import { PDF_LIMITS } from "../../lib/ingest/pdf";
import { UPLOAD_LIMITS } from "../../lib/ingest/pipeline";

const root = path.resolve(import.meta.dirname, "../..");

describe("the serverless Chromium", () => {
  it.skipIf(!!process.env.CHROMIUM_PACK_URL)("is the build the installed @sparticuz/chromium-min is made for", () => {
    const { version } = JSON.parse(fs.readFileSync(path.join(root, "node_modules/@sparticuz/chromium-min/package.json"), "utf8"));
    expect(CHROMIUM_PACK_URL).toContain(`/v${version}/chromium-v${version}-pack.`);
  });

  it("has every fallback font it names, and the routes that draw carry them", async () => {
    for (const { dir, files } of FALLBACK_FONTS) for (const f of files) {
      expect(fs.globSync(path.join(root, "node_modules", dir, f)), `${dir}/${f}`).not.toHaveLength(0);
    }
    // withWorkflow wraps the config in a function of Next's phase; as `next start` asks for it, it builds nothing.
    const config = typeof nextConfig === "function" ? await nextConfig("phase-production-server", { defaultConfig: {} }) : nextConfig;
    const includes = config.outputFileTracingIncludes ?? {};
    for (const route of ["/api/courses/*/uploads", "/api/slides/*/still", "/api/sessions/*/pictures", "/api/courses/*/units/*", "/api/maps", "/.well-known/workflow/v1/flow", "/api/sessions/*/ask", "/api/sessions/*/reports", "/api/nodes/*/repair", "/api/answers/*/promote"]) {
      expect(includes[route], route).toEqual(expect.arrayContaining(fallbackFontFiles()));
    }
  });

  it("carries the files that draw a PDF's pages to where the steps run, by the path they are read by", async () => {
    const config = typeof nextConfig === "function" ? await nextConfig("phase-production-server", { defaultConfig: {} }) : nextConfig;
    const carried = config.outputFileTracingIncludes!["/.well-known/workflow/**"].flatMap((glob) => fs.globSync(glob, { cwd: root })).map((f) => path.normalize(f));
    expect(carried).toEqual(expect.arrayContaining(FILES.map((f) => path.join("node_modules/unpdf/dist", `${f}.mjs`))));
  });

  it("lets the largest upload we take through the proxy, which else passes on the first 10 MB and no more", async () => {
    const config = typeof nextConfig === "function" ? await nextConfig("phase-production-server", { defaultConfig: {} }) : nextConfig;
    const [, n] = /^(\d+)mb$/.exec(String(config.experimental?.proxyClientMaxBodySize)) ?? [];
    expect(Number(n) * 1024 * 1024).toBeGreaterThanOrEqual(Math.max(UPLOAD_LIMITS.request, PDF_LIMITS.bytes + 1024 * 1024));
  });

  it.runIf(process.env.SERVERLESS_CHROMIUM === "1")("is the one that starts when asked for", async () => {
    const browser = await launchBrowser();
    try {
      expect(browser.version()).toMatch(/^158\./);
    } finally {
      await browser.close();
    }
  }, 120_000);
});
