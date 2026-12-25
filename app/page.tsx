import { existsSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { Choices } from "@/components/front/Choices";
import { front } from "@/components/front/font";
import { FrontTop } from "@/components/front/FrontTop";
import { HimCursor } from "@/components/front/HimCursor";
import { LessonBox } from "@/components/front/LessonBox";
import { Rest } from "@/components/front/Rest";
import { Shapes } from "@/components/front/Shapes";
import { PageSlide } from "@/components/site/PageSlide";
import { RoomLine } from "@/components/site/RoomStrip";
import { Shell } from "@/components/site/Shell";
import { copy } from "@/lib/copy";

export const metadata: Metadata = { title: copy.front.title };

/**
 * The demo video, once it's there. Looked for when the page is made: on every request in dev, so a video put there shows up
 * at once; once, at build time, in a build, where the page is static (on Vercel public/ is served by the CDN and isn't on a
 * function's disk, so looking at run time there found nothing).
 */
const VIDEO = "/video/demo.mp4";

/** The front page: him as the logo beside the name; a lesson to try, which he leads them to; then the tutorial or the video;
 *  then the three things he does, and an email for the day it's out. The courses are the page to its right (PageSlide). No
 *  footer: the page ends on its own pile (docs/design/front.md). */
export default function Front() {
  const video = existsSync(path.join(process.cwd(), "public", VIDEO)) ? VIDEO : null;
  return (
    <><RoomLine /><PageSlide><Shell at={null} corners={false} footer={false} className={`front ${front.variable}`}>
      <main>
        <FrontTop>
          <section className="f-first px-5 sm:px-10 lg:px-14">
            {/* Shapes that fall and come to rest beside the demo, on the floor of the first view. */}
            <Shapes />
            <div className="f-demo" data-front="demo">
              <div className="f-glow" aria-hidden />
              <div data-help="demo"><LessonBox /></div>
            </div>
            <div className="mt-5"><Choices video={video} /></div>
          </section>
        </FrontTop>
        <Rest />
      </main>
      <HimCursor video={video !== null} />
    </Shell></PageSlide></>
  );
}
