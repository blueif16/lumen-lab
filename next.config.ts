import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";
import { fallbackFontFiles } from "./lib/ingest/fonts";

/** A package's file by its real path, from the project root: pnpm keeps packages in node_modules/.pnpm, and a package that
 *  reads its own files by __dirname reads them there. */
const realFile = (pkg: string, file: string) =>
  `./${path.relative(process.cwd(), path.join(realpathSync(path.dirname(createRequire(path.join(process.cwd(), "package.json")).resolve(`${pkg}/package.json`))), file)).split(path.sep).join("/")}`;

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
  // playwright-core requires it when it loads, by a joined path (Dec 21: without it every page that imported
  // lib/ingest/browser.ts answered 500 on Vercel, "Cannot find module .../playwright-core/browsers.json")
  realFile("playwright-core", "browsers.json"),
];

/** Routes that start the headless browser. Its Chromium is downloaded at run time (lib/ingest/browser.ts), but the fonts
 *  it falls back to (lib/ingest/fonts.ts, 48 MB) are carried, by these functions only. The Workflow route runs the import's
 *  and the course maps' steps (lib/ingest/flow.ts, lib/roadmap/flow.ts), which draw slides. */
const DRAWS = ["/api/courses/*/uploads", "/api/catalog/*", "/api/maps", "/api/courses/*/units/*", "/api/slides/*/still", "/api/sessions/*/pictures", "/.well-known/workflow/v1/flow"];

const nextConfig: NextConfig = {
  devIndicators: false, // the badge sits on top of our toolbar
  serverExternalPackages: ["playwright", "sharp"],
  outputFileTracingIncludes: {
    "/**": READ_AT_RUN_TIME,
    "/api/**": ["./public/lab-assets/**/*"], // our shared 3D models and their parts files (lib/assets/store.ts)
    // The route the World runs Workflow steps through (lib/jobs/run.ts): a board job lists the 3D models too.
    "/.well-known/workflow/**": ["./public/lab-assets/**/*"],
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

// withWorkflow compiles "use workflow" and "use step" (lib/jobs/run.ts) and adds the route the World runs them through,
// /.well-known/workflow/v1/flow (generated under app/.well-known/, with its own .gitignore).
export default withWorkflow(nextConfig);
