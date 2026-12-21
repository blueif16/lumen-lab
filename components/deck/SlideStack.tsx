"use client";
// The slide on screen, the ones a key press away, and the ones in their hidden render check: all mounted on top of each
// other, with one showing. Moving only changes which one that is, so it's instant and nothing loads again.
import { memo, useCallback, useMemo, useState } from "react";
import { SlideFrame, type FrameHandle } from "@/components/frame/SlideFrame";
import { branchExit, childrenOf, nextId, parentId, prevId } from "@/lib/client/tree";
import type { SessionStore } from "@/lib/client/session-store";
import type { BBox, FrameSelection, FrameTap, StyleTokens, TreeNode } from "@/lib/types";
import { cx } from "./ui";

interface LayerProps {
  store: SessionStore;
  node: TreeNode;
  tokens: StyleTokens;
  visible: boolean;
  highlight: BBox | null;
  onKey: (key: string, repeat: boolean) => void;
  /** null: a tap asks about what's there, like any other selection. */
  onTap: ((tap: FrameTap) => void) | null;
  onLoaded: () => void;
}

const Layer = memo(function Layer({ store, node, tokens, visible, highlight, onKey, onTap, onLoaded }: LayerProps) {
  const { id, html } = node;
  // Hidden ones too: the companion wants to know what's on the next slide before the student gets there.
  const frame = useCallback((handle: FrameHandle) => {
    store.attach(id, handle);
    return () => store.attach(id, null);
  }, [store, id]);
  const onSelect = (selection: FrameSelection | null) => store.dispatch(selection ? { type: "select", selection } : { type: "unselect" });
  return (
    // Hidden with opacity: a frame that is off the screen or display:none is paused by the browser and can't be checked.
    <div inert={!visible} className={cx("absolute inset-0", visible ? "z-10" : "pointer-events-none z-0 opacity-0")}>
      <SlideFrame ref={frame} html={html} source={node.kind === "trunk" ? "upload" : "generated"} tokens={tokens} title={node.title}
        interactive={visible} highlight={highlight} onSelect={onSelect} onKey={onKey} onTap={onTap ?? undefined}
        onTargets={(targets) => store.teach({ type: "targets", nodeId: id, targets })} onPrint={(print) => store.dispatch({ type: "print", nodeId: id, print })}
        onTouch={() => store.teach({ type: "touched", onSlide: true })}
        // In Play he stops talking at the touch. A tap then goes on as before, and anything else waits for them.
        onDown={() => { if (store.getState().loop.play) store.teach({ type: "touched", onSlide: false }); }}
        onPlay={(play) => store.teach({ type: "play", nodeId: id, play })}
        onReport={(report) => { onLoaded(); store.report(id, html, report); }} />
    </div>
  );
}, (a, b) =>
  a.node.id === b.node.id && a.node.html === b.node.html && a.node.title === b.node.title && a.visible === b.visible &&
  a.highlight === b.highlight && a.tokens === b.tokens && a.onKey === b.onKey && a.onTap === b.onTap && a.onLoaded === b.onLoaded);

interface Props {
  store: SessionStore;
  /** As they are on the server, so slides still in their check are included. */
  nodes: TreeNode[];
  checking: string[];
  currentId: string;
  /** False while the current slide shows its placeholder instead. */
  show: boolean;
  tokens: StyleTokens;
  highlight: BBox | null;
  onKey: LayerProps["onKey"];
  onTap: LayerProps["onTap"];
}

export function SlideStack({ store, nodes, checking, currentId, show, tokens, highlight, onKey, onTap }: Props) {
  // The first slide gets the machine to itself; its neighbours load once it's up.
  const [started, setStarted] = useState(false);
  const onLoaded = useCallback(() => setStarted(true), []);

  const mounted = useMemo(() => {
    const exit = branchExit(nodes, currentId);
    const near = started || !show
      ? [nextId(nodes, currentId), prevId(nodes, currentId), parentId(nodes, currentId), childrenOf(nodes, currentId)[0]?.id, exit?.next?.id]
      : [];
    const wanted = new Set([currentId, ...near, ...checking]);
    // Always in the same order: moving an iframe inside the page makes it load again.
    return nodes.filter((n) => wanted.has(n.id) && n.status === "ready").sort((a, b) => (a.id < b.id ? -1 : 1));
  }, [nodes, currentId, checking, started, show]);

  return mounted.map((node) => {
    const visible = show && node.id === currentId;
    return (
      <Layer key={node.id} store={store} node={node} tokens={tokens} visible={visible}
        highlight={visible ? highlight : null} onKey={onKey} onTap={onTap} onLoaded={onLoaded} />
    );
  });
}
