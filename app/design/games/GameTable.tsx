"use client";
import { useState } from "react";
import { SlideFrame } from "@/components/frame/SlideFrame";
import type { StyleTokens, TemplateName } from "@/lib/types";
import data from "./games.json";

const NAMES: Partial<Record<TemplateName, string>> = {
  game_order: "Put in order", game_sort: "Sort into groups", game_match: "Match pairs", game_gap: "Fill the gap", game_label: "Label the drawing", pop_quiz: "Pop quiz",
};
const tokens = data.tokens as StyleTokens;

export function GameTable() {
  const [at, setAt] = useState(0);
  const [round, setRound] = useState(0);
  const game = data.games[at];
  const pick = (i: number) => { setAt(i); setRound((n) => n + 1); };
  return (
    <main className="flex h-dvh flex-col gap-3 p-3 lg:flex-row">
      <nav aria-label="Games" className="shrink-0 overflow-y-auto rounded-card bg-card p-3 max-lg:max-h-40 lg:w-64">
        {Object.entries(NAMES).map(([template, name]) => (
          <div key={template} className="mb-3">
            <h2 className="px-2 text-sm font-semibold">{name}</h2>
            {data.games.map((g, i) => g.template === template && (
              <button key={i} type="button" aria-current={i === at} onClick={() => pick(i)}
                className={`block w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-sm hover:bg-soft ${i === at ? "bg-line" : "text-ink-dim"}`}>{g.title}</button>
            ))}
          </div>
        ))}
        <button type="button" onClick={() => setRound(round + 1)} className="h-9 cursor-pointer rounded-md bg-slide px-3 text-sm font-semibold">Start this one again</button>
      </nav>
      <div className="min-h-0 min-w-0 flex-1"><SlideFrame key={`${at}:${round}`} html={game.html} source="generated" tokens={tokens} title={game.title} /></div>
    </main>
  );
}
