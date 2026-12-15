// pnpm smoke: one streamed call, plus a second one that should hit the prompt cache.
import { callModel } from "../lib/fireworks";

const system = "You are a terse assistant.\n" + "Background line for the prompt cache test. ".repeat(400);
for (const user of ["Say hello in one short sentence.", "Say goodbye in one short sentence."]) {
  const { text, record: r } = await callModel({ role: "answer", system, user, affinityKey: "smoke" });
  if (!text) throw new Error("no text came back");
  console.log(text.trim());
  console.log(`  ${r.servedModel}  first text ${Math.round(r.clientTtftMs!)} ms  total ${Math.round(r.totalMs)} ms  cached ${r.cachedPromptTokens}/${r.promptTokens}`);
}
