"use client";
// What he writes on the board: a heading, text, a formula or a note. Text is the answers' Markdown (bold, and maths in $…$),
// so nothing he writes reaches the page as HTML; a formula is KaTeX's own output, which escapes its input.
import katex from "katex";
import "katex/dist/katex.min.css";
import { memo, useMemo } from "react";
import { Markdown } from "@/components/deck/Markdown";
import { bareTex, markTerms } from "@/lib/board/terms";
import type { Thing } from "@/lib/board/types";

type Write = Extract<Thing, { type: "write" }>;

/** The one command he may not write himself, used to find the terms he marks: a class of ours, and nothing else. */
const trust = (c: { command: string; class?: string }) => c.command === "\\htmlClass" && /^bd-term-\d+$/.test(c.class ?? "");

const Formula = memo(function Formula({ tex, terms }: { tex: string; terms: string }) {
  const html = useMemo(() => {
    const bare = bareTex(tex);
    return katex.renderToString(terms ? markTerms(bare, JSON.parse(terms) as (string | null)[]) : bare, {
      displayMode: true, throwOnError: false, trust, strict: "ignore", maxSize: 20, maxExpand: 500, errorColor: "var(--color-failed-ink)",
    });
  }, [tex, terms]);
  return <div className="bd-formula-tex" dangerouslySetInnerHTML={{ __html: html }} />;
});

/** `terms`: the parts of a formula that are marked. Each gets the class bd-term-<its index>, so the mark can be put on it. */
export const Written = memo(function Written({ item, terms }: { item: Write; terms?: readonly (string | null)[] }) {
  return item.kind === "formula" ? <Formula tex={item.text} terms={terms?.some(Boolean) ? JSON.stringify(terms) : ""} /> : <Markdown text={item.text} />;
});
