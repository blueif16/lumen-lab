"use client";
// The rail across the top, on the canvas: the way back to the course's own page, which course this is, where in it the student is,
// and how far along. What can be done is in the dock at the bottom.
import Link from "next/link";
import { Breadcrumbs } from "@/components/tree/Breadcrumbs";
import "@/components/decor/decor.css";
import { copy } from "@/lib/copy";
import type { TreeNode } from "@/lib/types";
import { Progress } from "./Progress";
import { Icon } from "./ui";

interface Props { course: string; courseId: string; nodes: TreeNode[]; currentId: string; onJump: (nodeId: string) => void }

export function Rail({ course, courseId, nodes, currentId, onJump }: Props) {
  return (
    <header data-rail className="relative z-20 flex h-12 shrink-0 items-center gap-3 pl-3.5 pr-4 pt-1">
      <Link href={`/courses/${courseId}`} aria-label={copy.deck.backToCourse} title={copy.deck.backToCourse}
        className="key grid size-8 shrink-0 place-items-center rounded-[9px] bg-card text-ink hover:bg-soft">
        <Icon name="courses" size={16} />
      </Link>
      <p title={course} className="min-w-0 max-w-[30ch] shrink truncate text-[15px] font-semibold">{course}</p>
      <span aria-hidden className="h-5 w-[1.5px] shrink-0 rotate-[18deg] rounded-full bg-ink/25" />
      <div className="min-w-0 flex-1"><Breadcrumbs nodes={nodes} currentId={currentId} onJump={onJump} /></div>
      <Progress nodes={nodes} currentId={currentId} onJump={onJump} className="w-[min(42vw,540px)] shrink-0" />
    </header>
  );
}
