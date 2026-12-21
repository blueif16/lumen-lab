import type { NextConfig } from "next";
import { fallbackFontFiles } from "./lib/ingest/fonts";

/**
 * Files the server reads with fs at run time, by a path the build can't follow. On Vercel a function holds only what its
 * trace lists (public/ is served by the CDN, not from the function), so these are added to the trace. Keys are route globs
 * that match anywhere in the route ("/**" is every route); values are globs from the project root.
 */
const READ_AT_RUN_TIME = [
  "./lib/prompts/**/*", // lib/prompts/board.ts and build.ts
  "./samples/**/*", // the catalog's decks (lib/ingest/catalog.ts)
  "./public/slide-frame/**/*", // served to the headless browser (lib/ingest/browser.ts) and inlined (lib/roadmap/slides.ts)
  // served to the headless browser that opens a .pptx (lib/ingest/pptx.ts)
  "./node_modules/echarts/dist/echarts.min.js",
  "./node_modules/@aiden0z/pptx-renderer/dist/aiden0z-pptx-renderer.browser.es.js",
];

/** Routes that start the headless browser. Its Chromium is downloaded at run time (lib/ingest/browser.ts), but the fonts
 *  it falls back to (lib/ingest/fonts.ts, 48 MB) are carried, by these functions only. */
const DRAWS = ["/api/courses/*/uploads", "/api/catalog/*", "/api/maps", "/api/courses/*/units/*", "/api/slides/*/still", "/api/sessions/*/pictures"];

const nextConfig: NextConfig = {
  devIndicators: false, // the badge sits on top of our toolbar
  serverExternalPackages: ["better-sqlite3", "playwright", "sharp"],
  outputFileTracingIncludes: {
    "/**": READ_AT_RUN_TIME,
    "/api/**": ["./public/lab-assets/**/*"], // our shared 3D models and their parts files (lib/assets/store.ts)
    "/showcase": ["./tests/deck/mock-api.js"],
    ...Object.fromEntries(DRAWS.map((route) => [route, fallbackFontFiles()])),
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
