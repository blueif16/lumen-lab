import { llm, MODEL } from "../src/llm.ts";

const start = performance.now();
let firstToken: number | undefined;
let text = "";
let routedTo = "";

const stream = await llm.chat.completions.create({
  model: MODEL,
  messages: [{ role: "user", content: "Say hello in one short sentence." }],
  stream: true,
});

for await (const chunk of stream) {
  routedTo ||= chunk.model;
  const delta = chunk.choices[0]?.delta?.content;
  if (!delta) continue;
  firstToken ??= performance.now() - start;
  text += delta;
  process.stdout.write(delta);
}

if (!text) throw new Error(`${MODEL} returned no text`);
console.log(
  `\n\nOK ${MODEL} -> ${routedTo}: first text ${Math.round(firstToken!)} ms, total ${Math.round(performance.now() - start)} ms`,
);
