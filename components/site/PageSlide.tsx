// Going from one page to the next as if they lay side by side: the front page, then the courses, then a course. Going on, the
// page slides out to the left and the next one comes in from the right; going back is the other way round. A page takes part
// by standing in <PageSlide>, and a link says which way it goes with transitionTypes={FORWARD} or {BACK}. Any other link, and
// the browser's own Back button, changes the page at once (Next.js, "Designing view transitions"). The movement is in outside.css.
import { ViewTransition, type ReactNode } from "react";

export const FORWARD = ["page-forward"], BACK = ["page-back"];

const by = { "page-forward": "page-forward", "page-back": "page-back", default: "none" };

export const PageSlide = ({ children }: { children: ReactNode }) => <ViewTransition enter={by} exit={by} default="none">{children}</ViewTransition>;
