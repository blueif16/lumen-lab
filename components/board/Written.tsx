"use client";
// What he writes on the board: a heading, text, a formula or a note. Text is the answers' Markdown (bold, and maths in $…$),
// so nothing he writes reaches the page as HTML; a formula is KaTeX's own output, which escapes its input.
import katex from "katex";
import "katex/dist/katex.min.css";
import { memo, useMemo } from "react";
import { Markdown } from "@/components/deck/Markdown";
import type { Thing } from "@/lib/board/types";

type Write = Extract<Thing, { type: "write" }>;

/** A formula may come wrapped as maths in text would be: $…$, $$…$$, \[…\] or \(…\). */
export const bareTex = (text: string) =>
  text.trim().replace(/^\$\$([\s\S]*)\$\$$/, "$1").replace(/^\\\[([\s\S]*)\\\]$/, "$1").replace(/^\\\(([\s\S]*)\\\)$/, "$1")
    .replace(/^\$([\s\S]*)\$$/, "$1").trim();

const Formula = memo(function Formula({ tex }: { tex: string }) {
  const html = useMemo(
    () => katex.renderToString(bareTex(tex), {
      displayMode: true, throwOnError: false, trust: false, strict: "ignore", maxSize: 20, maxExpand: 500,
      errorColor: "var(--color-failed-ink)",
    }),
    [tex],
  );
  return <div className="bd-formula-tex" dangerouslySetInnerHTML={{ __html: html }} />;
});

export const Written = memo(function Written({ item }: { item: Write }) {
  return item.kind === "formula" ? <Formula tex={item.text} /> : <Markdown text={item.text} />;
});
