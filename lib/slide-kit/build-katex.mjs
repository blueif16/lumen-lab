// Copies KaTeX into public/slide-frame. Run after upgrading the katex package: node lib/slide-kit/build-katex.mjs
// The fonts go into the stylesheet as data: URIs, because the slide frame has an opaque origin: a font file would need a
// CORS header from the server, and its CSP allows no other requests anyway. Only woff2, which every current browser reads.
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const dist = new URL("node_modules/katex/dist/", root);
const out = new URL("public/slide-frame/", root);
const { version } = JSON.parse(readFileSync(new URL("node_modules/katex/package.json", root), "utf8"));

const css = readFileSync(new URL("katex.min.css", dist), "utf8").replace(/src:([^}]*?)(?=[;}])/g, (rule, sources) => {
  const file = /url\((fonts\/[\w-]+\.woff2)\)/.exec(sources)?.[1];
  if (!file) return rule;
  return `src:url(data:font/woff2;base64,${readFileSync(new URL(file, dist)).toString("base64")}) format("woff2")`;
});
if (/url\((?!data:)/.test(css)) throw new Error("A font is still loaded by URL");

writeFileSync(new URL("katex.css", out), `/* KaTeX ${version}, MIT. Built by lib/slide-kit/build-katex.mjs */\n${css}`);
writeFileSync(
  new URL("katex.js", out),
  `/* KaTeX ${version}, MIT. Copied by lib/slide-kit/build-katex.mjs */\n/* eslint-disable */\n${readFileSync(new URL("katex.min.js", dist), "utf8")}`,
);
