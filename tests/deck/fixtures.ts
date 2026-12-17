import type { Answer, AskEvent, SavedAsk, SessionView, TreeNode } from "../../lib/types";
import { DEFAULT_TOKENS } from "../../lib/types";

export const node = (id: string, label: string, patch: Partial<TreeNode> = {}): TreeNode => ({
  id, sessionId: "s", parentId: null, kind: "trunk", slideId: `sl_${id}`, label, order: Number(label) || 1, title: `Slide ${label}`,
  status: "ready", html: `<p>${id}</p>`, summary: "", eventId: null, template: null, repairs: 0, fallback: false, error: null,
  answers: [], ...patch,
});
export const branch = (id: string, parentId: string, label: string, order: number, patch: Partial<TreeNode> = {}): TreeNode =>
  node(id, label, { parentId, kind: "branch", slideId: null, order, title: `Branch ${label}`, status: "pending", html: "", ...patch });

export const answer = (id: string, nodeId: string, eventId: string, patch: Partial<Answer> = {}): Answer => ({
  id, nodeId, eventId, source: "popover", preset: null, question: "why?", selection: { kind: "slide", bbox: null, text: "" },
  text: "", status: "streaming", createdAt: 1000, promotedNodeId: null, ...patch,
});

export const askOn = (nodeId: string, patch: Partial<AskEvent> = {}): AskEvent => ({
  nodeId, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "why?", source: "popover", ...patch,
});

export const savedAsk = (eventId: string, nodeId: string, patch: Partial<SavedAsk> = {}): SavedAsk => ({
  eventId, ...askOn(nodeId), createdAt: 1000, ...patch,
});

export const view = (nodes: TreeNode[], patch: Partial<SessionView> = {}): SessionView => ({
  id: "s", courseId: "c", courseTitle: "Course", packVersion: 1, updateAvailable: false, tokens: DEFAULT_TOKENS, nodes, asks: [],
  // Without teaching, unless a test is about it: then the deck only does what the student asks for.
  prefs: { teaching: false, off: [] }, ...patch,
});
