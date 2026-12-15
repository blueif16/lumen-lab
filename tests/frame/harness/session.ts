// A study session to look at and test with: 48 slides, and branches where the student stopped to ask.
import { childLabel } from "../../../lib/labels";
import type { Answer, TreeNode } from "../../../lib/types";

const TITLES = ["Why bread rises", "Flour, water, salt", "What yeast eats", "Gluten is a net", "Kneading and resting", "The first rise", "Shaping a loaf", "Steam in the oven", "Crust and colour", "When to stop baking", "Sourdough starters", "Feeding a starter"];
const answer = (nodeId: string, i: number): Answer => ({
  id: `${nodeId}-answer-${i}`, nodeId, eventId: "e", source: "popover", preset: "why", question: null, selection: { kind: "slide", bbox: null, text: "" }, text: "Because.", status: "ready", createdAt: i, promotedNodeId: null,
});
const make = (id: string, parent: TreeNode | null, order: number, title: string, over: Partial<TreeNode> & { asked?: number } = {}): TreeNode => {
  const { asked = 0, ...rest } = over;
  return {
    id, sessionId: "s", parentId: parent?.id ?? null, kind: parent ? "branch" : "trunk", slideId: parent ? null : id, order, title,
    label: parent ? childLabel(parent.label, order) : String(order), status: "ready", html: "", summary: "", eventId: null, template: null, repairs: 0,
    fallback: false, error: null, answers: Array.from({ length: asked }, (_, i) => answer(id, i)), ...rest,
  };
};

const trunk = Array.from({ length: 48 }, (_, i) => make(`t${i + 1}`, null, i + 1, i < 12 ? TITLES[i] : `${TITLES[i % 12]}, part ${Math.floor(i / 12) + 1}`, { asked: { 2: 1, 4: 2, 9: 1, 31: 3 }[i + 1] }));
const t = (n: number) => trunk[n - 1];
const a = make("4a", t(4), 1, "A net made of two proteins");
const b = make("4b", t(4), 2, "Picture it: how folding stretches the net until it can hold the gas", { asked: 1 });
const b1 = make("4b1", b, 1, "Why wet dough feels weak at first");
const b2 = make("4b2", b, 2, "What resting does, hour by hour");
const b2a = make("4b2a", b2, 1, "The same dough after 1, 4 and 12 hours");
const b2a1 = make("4b2a1", b2a, 1, "Where the extra stretch comes from", { asked: 2 });
const b2a1a = make("4b2a1a", b2a1, 1, "Check: which dough tears first?");
const c = make("4c", t(4), 3, "Try it with a windowpane test", { status: "pending" });
const h1 = make("9a", t(9), 1, "Browning, step by step");
const h2 = make("9b", t(9), 2, "Sugar or protein: which one turns brown?", { status: "failed" });
const z = [1, 2, 3].map((i) => make(`31${i}`, t(31), i, ["The starter's two residents", "Sour or sweet? Temperature decides", "Quiz: what went wrong in this jar?"][i - 1]));
const last = make("48a", t(48), 1, "How often is too often?");
export const SESSION: TreeNode[] = [...trunk, a, b, b1, b2, b2a, b2a1, b2a1a, c, h1, h2, ...z, last];
