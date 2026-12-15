"use client";

// The course map. The teacher's slides are a line down the page, like stops on a route, and everything the student asked
// for grows out of that line in green. A stop turns solid once something has been asked there, so a glance down the line
// shows where the student got stuck.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { flatten, type TreeRow } from "@/lib/client/tree";
import { copy } from "@/lib/copy";
import type { TreeNode } from "@/lib/types";

const TRUNK_X = 22; // px from the left of a row to the trunk line
const STEP = 22; // how far each level moves to the right
const MIDDLE = 19; // px from the top of a row to the middle of its first line, where the lines meet the node
const lineX = (depth: number) => TRUNK_X + depth * STEP;

export interface TreeDrawerProps {
  nodes: TreeNode[];
  currentId: string;
  open: boolean;
  onClose: () => void;
  onJump: (nodeId: string) => void;
}

export function TreeDrawer({ nodes, currentId, open, onClose, onJump }: TreeDrawerProps) {
  const rows = useMemo(() => flatten(nodes), [nodes]);
  // Where the student has walked to with the arrow keys, until the deck moves to another slide.
  const [focused, setFocused] = useState<{ id: string; on: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });

  const lastTrunk = rows.findLastIndex((r) => r.depth === 0);

  // One row can be reached with Tab: the one last focused here, or else the current slide.
  const has = (id: string) => rows.some((r) => r.node.id === id);
  const tabStop = focused?.on === currentId && has(focused.id) ? focused.id : has(currentId) ? currentId : (rows[0]?.node.id ?? null);

  const rowOf = (id: string) => list.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`);
  const focusRow = (row: TreeRow | undefined) => row && rowOf(row.node.id)?.focus();

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const here = list.current;
    const row = rowOf(currentId);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "center" });
    return () => {
      // Closing makes the drawer inert, which drops the focus. Give it back to whatever had it.
      const now = document.activeElement;
      if ((!now || now === document.body || here?.contains(now)) && before?.isConnected) before.focus({ preventScroll: true });
    };
    // Only on opening. A jump while it's open is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const row = rowOf(currentId);
    if (list.current?.contains(document.activeElement)) row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }, [currentId, open]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      return onClose();
    }
    const at = rows.findIndex((r) => r.node.id === tabStop);
    const row = rows[at];
    if (!row || !list.current?.contains(e.target as Node)) return;
    const moves: Record<string, () => void> = {
      ArrowDown: () => focusRow(rows[at + 1]),
      ArrowUp: () => focusRow(rows[at - 1]),
      ArrowRight: () => row.children && focusRow(rows[at + 1]),
      ArrowLeft: () => focusRow(rows.find((r) => r.node.id === row.node.parentId)),
      Home: () => focusRow(rows[0]),
      End: () => focusRow(rows.at(-1)),
      Enter: () => onJump(row.node.id),
      " ": () => onJump(row.node.id),
    };
    const move = moves[e.key] ?? (/^\d$/.test(e.key) ? () => typeNumber(e.key) : null);
    if (!move) return; // T, C and / still belong to the deck
    e.preventDefault();
    e.stopPropagation(); // or the arrows would turn the deck's pages too
    move();
  }

  /** Typing 4 2 goes to slide 42. */
  function typeNumber(digit: string) {
    const now = Date.now();
    const text = now - typed.current.at < 800 ? typed.current.text + digit : digit;
    typed.current = { text, at: now };
    focusRow(rows.find((r) => r.depth === 0 && r.node.label === text) ?? rows.find((r) => r.depth === 0 && r.node.label.startsWith(text)));
  }

  return (
    <aside
      inert={!open}
      onKeyDown={onKeyDown}
      className={`fixed inset-y-0 left-0 z-40 flex w-[min(400px,100vw)] flex-col bg-paper text-ink transition-[translate] duration-200 ease-out ${open ? "translate-x-0 shadow-card" : "-translate-x-full"}`}
    >
      <header className="flex items-center justify-between pb-2 pl-5 pr-3 pt-4">
        <h2 id="course-map" className="text-lg font-semibold">{copy.tree.title}</h2>
        <button type="button" onClick={onClose} aria-label={copy.tree.close} className="grid size-9 cursor-pointer place-items-center rounded-lg text-ink-dim hover:bg-paper-2 hover:text-ink focus-visible:outline-ink!">
          <svg viewBox="0 0 16 16" className="size-4" aria-hidden><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </header>
      <div ref={list} role="tree" aria-labelledby="course-map" className="flex-1 overflow-y-auto overscroll-contain px-2 pb-8 pt-1">
        {rows.map((row, i) => (
          <Row
            key={row.node.id}
            row={row}
            current={row.node.id === currentId}
            tabbable={row.node.id === tabStop}
            trunkStarts={i === 0}
            // The trunk line runs on past this row as long as another slide of the course follows.
            trunkGoesOn={i < lastTrunk}
            onFocus={() => setFocused({ id: row.node.id, on: currentId })}
            onJump={() => onJump(row.node.id)}
          />
        ))}
      </div>
    </aside>
  );
}

function Row({ row, current, tabbable, trunkStarts, trunkGoesOn, onFocus, onJump }: {
  row: TreeRow; current: boolean; tabbable: boolean; trunkStarts: boolean; trunkGoesOn: boolean; onFocus: () => void; onJump: () => void;
}) {
  const { node, depth, open } = row;
  const trunk = depth === 0;
  const answers = node.answers.length;
  return (
    <div
      role="treeitem"
      data-node={node.id}
      aria-level={depth + 1}
      aria-posinset={row.position}
      aria-setsize={row.of}
      aria-expanded={row.children ? true : undefined}
      aria-selected={current}
      aria-current={current ? "page" : undefined}
      tabIndex={tabbable ? 0 : -1}
      onFocus={onFocus}
      onClick={onJump}
      className="relative flex min-h-[38px] scroll-my-16 cursor-pointer items-start gap-3 rounded-lg py-[9px] pr-3 hover:bg-paper-2 focus-visible:outline-ink! focus-visible:-outline-offset-2!"
      style={{ paddingLeft: lineX(depth) + (trunk ? 22 : 14) }}
    >
      <Lines depth={depth} open={open} grows={row.children > 0} trunkStarts={trunkStarts} trunkGoesOn={trunkGoesOn} />
      <Stop node={node} depth={depth} asked={answers > 0 || row.children > 0} />
      <span className="min-w-0 flex-1 text-sm leading-5">
        {/* The current slide is marked the way you'd mark a line on paper. */}
        <span className={`line-clamp-2 ${trunk ? "font-medium" : ""} ${current ? "-ml-1" : ""}`}>
          <span className={current ? "rounded-[3px] bg-marker box-decoration-clone px-1 py-0.5" : ""}>
            {!trunk && <span className="mr-1.5 font-mono text-xs text-branch-ink">{node.label}</span>}
            {node.title}
          </span>
        </span>
        {node.status === "pending" && <span className="block text-xs text-ink-dim">{copy.tree.pending}</span>}
        {node.status === "failed" && <span className="block text-xs font-medium text-alert">{copy.tree.failed}</span>}
      </span>
      {answers > 0 && <span className="shrink-0 text-xs leading-5 text-ink-dim">{copy.tree.answers(answers)}</span>}
    </div>
  );
}

/** A numbered stop for the teacher's slide, a bud for a slide that grew from one. */
function Stop({ node, depth, asked }: { node: TreeNode; depth: number; asked: boolean }) {
  if (depth === 0) {
    const look = asked ? "bg-branch-ink text-paper" : "bg-paper text-ink-dim ring-[1.5px] ring-inset ring-paper-line";
    return (
      <span className={`absolute grid h-[22px] min-w-[26px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full px-1.5 font-mono text-xs font-medium ${look}`} style={{ left: lineX(0), top: MIDDLE }}>
        {node.label}
      </span>
    );
  }
  const look = { ready: "bg-branch-ink", pending: "bg-paper ring-2 ring-inset ring-branch-ink animate-pulse", failed: "bg-alert" }[node.status];
  return <span aria-hidden className={`absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${look}`} style={{ left: lineX(depth), top: MIDDLE }} />;
}

function Lines({ depth, open, grows, trunkStarts, trunkGoesOn }: { depth: number; open: boolean[]; grows: boolean; trunkStarts: boolean; trunkGoesOn: boolean }) {
  const green = "absolute border-branch-ink";
  return (
    <span aria-hidden>
      {(depth === 0 || trunkGoesOn) && (
        <span className="absolute w-[3px] -translate-x-1/2 bg-paper-line" style={{ left: lineX(0), top: trunkStarts ? MIDDLE : 0, bottom: trunkGoesOn ? 0 : undefined, height: trunkGoesOn ? undefined : trunkStarts ? 0 : MIDDLE }} />
      )}
      {/* Levels above this one whose branch carries on further down. */}
      {open.map((goesOn, level) => goesOn && !(level === 0 && trunkGoesOn) && (
        <span key={level} className={`${green} inset-y-0 border-l-2`} style={{ left: lineX(level) - 1 }} />
      ))}
      {/* From this slide down to the first one that grew from it. */}
      {grows && !(depth === 0 && trunkGoesOn) && <span className={`${green} bottom-0 border-l-2`} style={{ left: lineX(depth) - 1, top: MIDDLE }} />}
      {depth > 0 && (
        <span className={`${green} rounded-bl-[10px] border-b-2 border-l-2`} style={{ left: lineX(depth - 1) - 1, width: STEP, top: 0, height: MIDDLE + 1 }} />
      )}
    </span>
  );
}
