"use client";
import { useState } from "react";
import { SlideFrame } from "@/components/frame/SlideFrame";
import { DEFAULT_TOKENS } from "@/lib/types";
import { SCENES, slideOf } from "./examples";

const SUBJECTS = [...new Set(SCENES.map((s) => s.subject))];

export function SceneTable() {
  const [id, setId] = useState(SCENES[0].id);
  const [round, setRound] = useState(0);
  const [source, setSource] = useState(false);
  const scene = SCENES.find((s) => s.id === id)!;
  const pick = (next: string) => { setId(next); setRound((n) => n + 1); };
  return (
    <main className="flex h-dvh flex-col gap-3 p-3 lg:flex-row">
      <nav aria-label="Scenes" className="shrink-0 overflow-y-auto rounded-card bg-card p-3 max-lg:max-h-40 lg:w-64">
        {SUBJECTS.map((subject) => (
          <div key={subject} className="mb-3">
            <h2 className="px-2 text-sm font-semibold">{subject}</h2>
            {SCENES.map((s) => s.subject === subject && (
              <button key={s.id} type="button" aria-current={s.id === id} onClick={() => pick(s.id)}
                className={`block w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-sm hover:bg-soft ${s.id === id ? "bg-line" : "text-ink-dim"}`}>{s.title}</button>
            ))}
          </div>
        ))}
        <label className="mt-3 flex cursor-pointer items-center gap-2 px-2 text-sm">
          <input type="checkbox" checked={source} onChange={(e) => setSource(e.target.checked)} />
          Show what the model writes for it
        </label>
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        <div className="min-h-0 flex-1"><SlideFrame key={round} html={slideOf(scene)} source="generated" tokens={DEFAULT_TOKENS} title={scene.title} /></div>
        {source && <pre className="max-h-64 shrink-0 overflow-auto rounded-card bg-card p-3 text-xs whitespace-pre-wrap">{JSON.stringify(scene.scene, null, 1)}</pre>}
      </div>
    </main>
  );
}
