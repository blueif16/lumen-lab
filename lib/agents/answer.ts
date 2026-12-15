// The answer agent: streams Markdown within a word limit.
import { callModel } from "../fireworks";
import { agentUser } from "../prompts/build";
import type { Handoff } from "../types";
import type { AgentContext } from "./context";

/** `complete` is false when the text stopped partway: an error, a timeout or the length limit. */
export async function writeAnswer(
  ctx: AgentContext, handoff: Handoff, onDelta: (text: string) => void,
): Promise<{ text: string; complete: boolean }> {
  let text = "";
  try {
    const { record } = await ctx.gate(() => callModel({
      ...ctx.call, role: "answer", nodeKey: handoff.parent, user: agentUser(handoff),
      onDelta: (t) => { text += t; onDelta(t); },
    }));
    return { text: text.trim(), complete: record.status === "ok" && !!text.trim() };
  } catch (e) {
    console.error("answer failed:", (e as Error).message);
    return { text: text.trim(), complete: false };
  }
}
