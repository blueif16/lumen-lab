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

/** PDF.js for the headless browser, which draws the pages of a PDF (lib/ingest/page-pictures.ts). By the package's own link in
 *  node_modules: the build follows its imports to node_modules/.pnpm by itself, but then the path we read it by isn't there. */
const PDF_JS = "./node_modules/unpdf/dist/pdfjs*.mjs";

/** Routes that start the headless browser. Its Chromium is downloaded at run time (lib/ingest/browser.ts), but the fonts
 *  it falls back to (lib/ingest/fonts.ts, 48 MB) are carried, by these functions only. The Workflow route runs the import's
 *  and the course maps' steps (lib/ingest/flow.ts, lib/roadmap/flow.ts), which draw slides and pages. A slide made in a
 *  lesson is drawn and looked at after the answer, in the function that made it (lib/agents/second-look.ts). */
const DRAWS = [
  "/api/courses/*/uploads", "/api/catalog/*", "/api/maps", "/api/courses/*/units/*", "/api/slides/*/still", "/api/sessions/*/pictures", "/.well-known/workflow/v1/flow",
  "/api/sessions/*/ask", "/api/sessions/*/reports", "/api/nodes/*/repair", "/api/answers/*/promote",
];

const nextConfig: NextConfig = {
  devIndicators: false, // the badge sits on top of our toolbar
  serverExternalPackages: ["playwright", "sharp"],
  // Where files are kept on this server's disk, the browser sends them through proxy.ts, and Next passes on the first 10 MB of a
  // request if nothing is said here: the rest was gone, and the form with it. This is our largest upload (UPLOAD_LIMITS.request in
  // lib/ingest/pipeline.ts); the routes refuse what is too large for them by its length, before they read it.
  experimental: { proxyClientMaxBodySize: "400mb" },
  outputFileTracingIncludes: {
    "/**": READ_AT_RUN_TIME,
    "/api/**": ["./public/lab-assets/**/*"], // our shared 3D models and their parts files (lib/assets/store.ts)
    // The route the World runs Workflow steps through (lib/jobs/run.ts): a board job lists the 3D models too, and the pages of
    // somebody's own PDF are looked at in a course map's steps.
    "/.well-known/workflow/**": ["./public/lab-assets/**/*", PDF_JS],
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
