// Every address that leads nowhere: a wrong one, somebody else's course, or a course or a lesson that was deleted. In the look
// of the courses' pages, with the one way on (docs/design/courses.md). Next sends this file with every page, so it stays small.
import type { Metadata } from "next";
import Link from "next/link";
import { front } from "@/components/front/font";
import { Name } from "@/components/front/Name";
import { Mascot } from "@/components/guide/Mascot";
import { Shell } from "@/components/site/Shell";
import { copy } from "@/lib/copy";

const words = copy.notFound;
export const metadata: Metadata = { title: `${words.title} · ${copy.app.name}` };

export default function NotFound() {
  return (
    <Shell at={null} corners={false} footer={false} className={`front ${front.variable}`}>
      <main className="c-page">
        <Name />
        <div className="c-head c-nowhere">
          <div>
            <h1 className="c-title">{words.title}</h1>
            <p className="c-lede">{words.body}</p>
            <Link href="/courses" className="c-go c-go-big mt-9">{words.courses}</Link>
          </div>
          <Mascot face="puzzled" size={260} />
        </div>
      </main>
    </Shell>
  );
}
