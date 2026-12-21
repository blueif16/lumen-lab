import { existsSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { Google_Sans_Flex } from "next/font/google";
import { Choices } from "@/components/front/Choices";
import { FrontTop } from "@/components/front/FrontTop";
import { Rest } from "@/components/front/Rest";
import { Shapes } from "@/components/front/Shapes";
import { LiveFrame } from "@/components/site/LiveFrame";
import { Shell } from "@/components/site/Shell";
import { copy } from "@/lib/copy";

/**
 * The front page's own type: Google Sans Flex, under the SIL Open Font License 1.1 (google/fonts, ofl/googlesansflex,
 * checked Dec 20, 2026), self-hosted by next/font. Only this page uses it (docs/design/front.md).
 */
const front = Google_Sans_Flex({ variable: "--font-front", subsets: ["latin"], axes: ["ROND", "opsz"], display: "swap" });

export const metadata: Metadata = { title: copy.front.title };

/**
 * The demo video, once it's there. Looked for when the page is made: on every request in dev, so a video put there shows up
 * at once; once, at build time, in a build, where the page is static (on Vercel public/ is served by the CDN and isn't on a
 * function's disk, so looking at run time there found nothing).
 */
const VIDEO = "/video/demo.mp4";

/** The front page: him as the logo beside the name; the live demo, which he leads them to; then the tutorial or the video;
 *  then the three things he does, and the way in again. No footer: the page ends on its own pile (docs/design/front.md). */
export default function Front() {
  const video = existsSync(path.join(process.cwd(), "public", VIDEO)) ? VIDEO : null;
  return (
    <Shell at={null} corners={false} footer={false} className={`front ${front.variable}`}>
      <main>
        <FrontTop video={video !== null}>
          <section className="f-first px-5 sm:px-10 lg:px-14">
            {/* Shapes that fall and come to rest beside the demo, on the floor of the first view. */}
            <Shapes />
            <div className="f-demo" data-front="demo">
              <div className="f-glow" aria-hidden />
              <div data-help="demo"><LiveFrame bare /></div>
            </div>
            <div className="mt-5"><Choices video={video} /></div>
          </section>
        </FrontTop>
        <Rest />
      </main>
    </Shell>
  );
}
