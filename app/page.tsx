import { existsSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { Google_Sans_Flex } from "next/font/google";
import { connection } from "next/server";
import { Choices } from "@/components/front/Choices";
import { FrontTop } from "@/components/front/FrontTop";
import { Shapes } from "@/components/front/Shapes";
import { AboutSections } from "@/components/site/AboutSections";
import { LiveFrame } from "@/components/site/LiveFrame";
import { Shell } from "@/components/site/Shell";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";
import { viewerId } from "@/lib/account";

/**
 * The front page's own type: Google Sans Flex, under the SIL Open Font License 1.1 (google/fonts, ofl/googlesansflex,
 * checked Dec 20, 2026), self-hosted by next/font. Only this page uses it (docs/design/front.md).
 */
const front = Google_Sans_Flex({ variable: "--font-front", subsets: ["latin"], axes: ["ROND", "opsz"], display: "swap" });

export const metadata: Metadata = { title: copy.front.title };

/** The demo video, once it's there. */
const VIDEO = "/video/demo.mp4";

/** The front page: him as the logo beside the name; the live demo, which he leads them to; then the tutorial or the video (docs/design/front.md). */
export default async function Front() {
  await connection(); // which catalog courses are already yours is read for each visit, and the video may arrive at any time
  const added = addedFromCatalog(await viewerId());
  const video = existsSync(path.join(process.cwd(), "public", VIDEO)) ? VIDEO : null;
  return (
    <Shell at={null} corners={false} className={`front ${front.variable}`}>
      <main>
        <FrontTop video={video !== null}>
          <section className="f-first px-5 sm:px-10 lg:px-14">
            {/* The demo, with a small composition of shapes on each side of it. */}
            <div className="f-row">
              <Shapes side="left" />
              <div className="f-demo" data-front="demo">
                <div className="f-glow" aria-hidden />
                <div data-help="demo"><LiveFrame bare /></div>
              </div>
              <Shapes side="right" />
            </div>
            <div className="mt-5"><Choices video={video} /></div>
          </section>
        </FrontTop>
        <AboutSections added={added} />
      </main>
    </Shell>
  );
}
