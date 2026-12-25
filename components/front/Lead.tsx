// The top of a page under /courses that is a list to look through (what they know, what they saved): its name and a sentence on
// one field of colour, low, so the list begins in the first view. Its measures are in courses.css, with those of a course's page.
import type { ReactNode } from "react";

export function Lead({ title, fill, beside, children }: { title: string; fill: string; /** To the right of the words. */ beside?: ReactNode; children: ReactNode }) {
  return (
    <header className="c-head c-lead" style={{ background: fill }}>
      <div>
        <h1 className="c-title">{title}</h1>
        <p className="c-lede">{children}</p>
      </div>
      {beside}
    </header>
  );
}
