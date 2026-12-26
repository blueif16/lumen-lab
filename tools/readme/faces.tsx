// Draws the README's pictures of him from the app's own component, so they can't drift from how he looks (components/guide/
// LiveMascot.tsx). Writes .github/readme/face-<face>.svg and faces.svg, the four a lesson can choose side by side.
//   pnpm tsx tools/readme/faces.tsx
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { LiveMascot } from "../../components/guide/LiveMascot";
import { MASCOT_COLOR } from "../../components/guide/Mascot";
import type { Face } from "../../lib/types";

const OUT = path.resolve(import.meta.dirname, "../../.github/readme");
const INK = "#15183a";
const FACES: Face[] = ["attentive", "curious", "pleased", "puzzled", "thinking"];

/** The colours as they are, since a picture on GitHub has no style sheet of ours. */
const drawn = (face: Face) =>
  renderToStaticMarkup(<LiveMascot face={face} shape="drop" size={64} />)
    .replaceAll("var(--color-ink)", INK).replaceAll("var(--color-companion)", MASCOT_COLOR.purple);

mkdirSync(OUT, { recursive: true });
for (const face of FACES) {
  // His glow reaches past his box, so the picture has a margin.
  const svg = drawn(face).replace(/<svg[^>]*>/, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 88 88" width="88" height="88">');
  writeFileSync(path.join(OUT, `face-${face}.svg`), `${svg}\n`);
}
console.log(`${FACES.length} faces -> .github/readme`);
