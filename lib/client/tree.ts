// Walking the session tree. Pure functions over the flat node list that the server sends.
// The trunk is one sequence; the children of any node are another. Left and right stay inside one sequence.
import type { TreeNode } from "../types";

const byOrder = (a: TreeNode, b: TreeNode) => a.order - b.order;
const find = (nodes: TreeNode[], id: string) => nodes.find((n) => n.id === id) ?? null;

/** The sequence a node belongs to: the whole trunk, or every slide under the same parent. Includes the node. */
export function siblings(nodes: TreeNode[], id: string): TreeNode[] {
  const node = find(nodes, id);
  if (!node) return [];
  return nodes
    .filter((n) => (node.kind === "trunk" ? n.kind === "trunk" : n.kind === "branch" && n.parentId === node.parentId))
    .sort(byOrder);
}

function step(nodes: TreeNode[], id: string, by: 1 | -1): TreeNode | null {
  const row = siblings(nodes, id);
  return row[row.findIndex((n) => n.id === id) + by] ?? null;
}

/** null on the last slide of a sequence. A branch never runs on into the trunk: the end bar offers the way out. */
export const nextId = (nodes: TreeNode[], id: string): string | null => step(nodes, id, 1)?.id ?? null;
export const prevId = (nodes: TreeNode[], id: string): string | null => step(nodes, id, -1)?.id ?? null;
export const parentId = (nodes: TreeNode[], id: string): string | null => {
  const node = find(nodes, id);
  return node?.parentId ? (find(nodes, node.parentId)?.id ?? null) : null;
};

/** From the trunk slide down to the node itself. Empty when the id is unknown. */
export function pathTo(nodes: TreeNode[], id: string): TreeNode[] {
  const path: TreeNode[] = [];
  for (let n = find(nodes, id); n && !path.includes(n); n = n.parentId ? find(nodes, n.parentId) : null) path.unshift(n);
  return path;
}

/**
 * Where the end bar leads, or null when `id` isn't the last slide of a branch.
 * back: the slide the branch grew from. next: the slide after it, climbing out of nested branches that are also finished,
 * so 4.b.1 continues to 4.c when there is one and to 5 when there isn't. null at the end of the course.
 */
export function branchExit(nodes: TreeNode[], id: string): { back: TreeNode; next: TreeNode | null } | null {
  const path = pathTo(nodes, id);
  const back = path.at(-2);
  if (!back || path.at(-1)!.kind !== "branch" || nextId(nodes, id)) return null;
  for (const ancestor of path.slice(0, -1).reverse()) {
    const next = step(nodes, ancestor.id, 1);
    if (next) return { back, next };
  }
  return { back, next: null };
}

const trunkOf = (nodes: TreeNode[]) => nodes.filter((n) => n.kind === "trunk").sort(byOrder);
export const firstTrunk = (nodes: TreeNode[]): TreeNode | null => trunkOf(nodes)[0] ?? null;

/** The children of a node in order; null gives the trunk. */
export const childrenOf = (nodes: TreeNode[], id: string | null): TreeNode[] =>
  id === null ? trunkOf(nodes) : nodes.filter((n) => n.kind === "branch" && n.parentId === id).sort(byOrder);

export interface TreeRow {
  node: TreeNode;
  /** 0 for the trunk */
  depth: number;
  /** For each level from 1 to depth: does that level's line carry on below this row? Draws the connectors. */
  open: boolean[];
  children: number;
  /** 1-based place in its sequence, and the length of that sequence */
  position: number;
  of: number;
}

/** The tree in reading order, each trunk slide followed by everything that grew from it. */
export function flatten(nodes: TreeNode[]): TreeRow[] {
  const kids = new Map<string, TreeNode[]>();
  for (const n of nodes) {
    if (n.kind === "branch" && n.parentId) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
  }
  const rows: TreeRow[] = [];
  const seen = new Set<string>();
  const visit = (node: TreeNode, depth: number, open: boolean[], position: number, of: number) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    const children = (kids.get(node.id) ?? []).sort(byOrder);
    rows.push({ node, depth, open, children: children.length, position, of });
    children.forEach((c, i) => visit(c, depth + 1, [...open, i < children.length - 1], i + 1, children.length));
  };
  trunkOf(nodes).forEach((n, i, trunk) => visit(n, 0, [], i + 1, trunk.length));
  return rows;
}

/** The slide after this one, past the end of a branch as well: ↓ and the toolbar's arrow while the companion teaches. */
export const slideAfter = (nodes: TreeNode[], id: string): string | null => nextId(nodes, id) ?? branchExit(nodes, id)?.next?.id ?? null;
/** The one before it. The first slide of a branch has the slide it grew from. */
export const slideBefore = (nodes: TreeNode[], id: string): string | null => prevId(nodes, id) ?? parentId(nodes, id);
