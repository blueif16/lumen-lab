"use client";
// The slide on screen, the ones a key press away, and the ones in their hidden render check: all mounted on top of each
// other, with one showing. Moving only changes which one that is, so it's instant and nothing loads again.
import { memo, useCallback, useMemo, useState, type Ref } from "react";
import { SlideFrame, type FrameHandle } from "@/components/frame/SlideFrame";
import { branchExit, childrenOf, nextId, parentId, prevId } from "@/lib/client/tree";
import type { SessionStore } from "@/lib/client/session-store";
import type { BBox, FrameSelection, StyleTokens, TreeNode } from "@/lib/types";
import { cx } from "./ui";

interface LayerProps {
  store: SessionStore;
  node: TreeNode;
  tokens: StyleTokens;
  visible: boolean;
  highlight: BBox | null;
  frame?: Ref<FrameHandle>;
  onKey: (key: string) => void;
  onLoaded: () => void;
}

const Layer = memo(function Layer({ store, node, tokens, visible, highlight, frame, onKey, onLoaded }: LayerProps) {
  const { id, html } = node;
  const onSelect = (selection: FrameSelection | null) => store.dispatch(selection ? { type: "select", selection } : { type: "unselect" });
  return (
    // Hidden with opacity: a frame that is off the screen or display:none is paused by the browser and can't be checked.
    <div inert={!visible} className={cx("absolute inset-0", visible ? "z-10" : "pointer-events-none z-0 opacity-0")}>
      <SlideFrame ref={frame} html={html} source={node.kind === "trunk" ? "upload" : "generated"} tokens={tokens} title={node.title}
        interactive={visible} highlight={highlight} onSelect={onSelect} onKey={onKey}
        onReport={(report) => { onLoaded(); store.report(id, html, report); }} />
    </div>
  );
}, (a, b) =>
  a.node.id === b.node.id && a.node.html === b.node.html && a.node.title === b.node.title && a.visible === b.visible &&
  a.highlight === b.highlight && a.frame === b.frame && a.tokens === b.tokens && a.onKey === b.onKey && a.onLoaded === b.onLoaded);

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
  /** Gets the slide on screen. */
  frame: Ref<FrameHandle>;
  onKey: (key: string) => void;
}

export function SlideStack({ store, nodes, checking, currentId, show, tokens, highlight, frame, onKey }: Props) {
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
        highlight={visible ? highlight : null} frame={visible ? frame : undefined} onKey={onKey} onLoaded={onLoaded} />
    );
  });
}
