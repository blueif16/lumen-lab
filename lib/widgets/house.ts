// The one look every widget has, in every course: ours, never the teacher's (the games' rule, docs/UI.md, which since
// Dec 24, 2026 holds for widgets too). The colours are the app's own (app/globals.css), named there by what they mean;
// public/widget-frame/house.css has the parts widgets share (buttons, progress, a reason after an answer) and says how to use them.
import type { StyleTokens } from "../types";

export const HOUSE_TOKENS: StyleTokens = {
  colors: {
    bg: "#f7fafe", surface: "#ffffff", text: "#1d2350", muted: "#565e8a",
    primary: "#2676c4", accent: "#d9730d", border: "#cbd8e8",
  },
  fonts: { heading: "Lexend, system-ui, sans-serif", body: "Lexend, system-ui, sans-serif", mono: "ui-monospace, monospace" },
  type: { title: 64, heading: 40, body: 30, small: 22 },
  spacing: { margin: 88, gap: 32, radius: 10 },
  tone: "Plain and friendly, like a good tutor.",
};
