// A small Vite server for the harness page. It serves the app's own components, theme and public/ folder, so the frame
// runs exactly as it does in the app, without needing a Next server or a route in the app.
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createViteServer } from "vitest/node";

const repo = fileURLToPath(new URL("../../../", import.meta.url));

/** Desktop Chrome gives every sandboxed frame its own process. Playwright's headless build only does with this switch. */
export const launch = () => chromium.launch({ args: ["--site-per-process"] });

export async function startHarness() {
  // Tailwind's own packages, reached through the one the app depends on.
  const tailwind = createRequire(createRequire(import.meta.url).resolve("@tailwindcss/turbopack"));
  const { compile } = tailwind("@tailwindcss/node");
  const { Scanner } = tailwind("@tailwindcss/oxide");

  /** Milliseconds the kit's stylesheet keeps the browser waiting, and how often it was asked for since. */
  const stylesheet = { delay: 0, asked: 0 };
  const server = await createViteServer({
    configFile: false,
    root: join(repo, "tests/frame/harness"),
    publicDir: join(repo, "public"),
    cacheDir: join(tmpdir(), "learnease-harness-vite"),
    logLevel: "error",
    resolve: { alias: [{ find: /^@\//, replacement: repo }] },
    optimizeDeps: { include: ["react", "react-dom/client", "react/jsx-dev-runtime", "zod"] },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null, fs: { allow: [repo] } },
    plugins: [
      {
        name: "slow-stylesheet",
        configureServer(vite) {
          vite.middlewares.use("/slide-frame/slide.css", (_req, _res, next) => {
            stylesheet.asked++;
            setTimeout(next, stylesheet.delay);
          });
        },
      },
      {
        name: "app-theme",
        enforce: "pre",
        async load(id) {
          if (!id.endsWith("/app/globals.css")) return null;
          const compiler = await compile(readFileSync(id, "utf8"), { base: join(repo, "app"), onDependency() {} });
          const scanner = new Scanner({ sources: ["components", "tests/frame/harness"].map((d) => ({ base: join(repo, d), pattern: "**/*", negated: false })) });
          return compiler.build(scanner.scan());
        },
      },
    ],
  });
  await server.listen();
  const address = server.httpServer!.address();
  if (typeof address !== "object" || !address) throw new Error("The harness server has no address");
  return { url: `http://127.0.0.1:${address.port}/`, stylesheet, close: () => server.close() };
}
