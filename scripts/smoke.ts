// pnpm smoke: whether the model really works, in under a minute and for about three cents. Sonnet and Haiku each answer twice
// (the second time out of the cache), Sonnet writes a real widget in its real shape, and Haiku looks at a picture.
import sharp from "sharp";
import { jobSchema } from "../lib/agents/board-job";
import { widgetSpecSchema } from "../lib/board/types";
import { callModel, type CallResult } from "../lib/model";
import { SESSION_PATH } from "../lib/prompts/parts";
import { WIDGET_KIT_MD } from "../lib/widgets";

const said = (what: string, { text, record: r }: CallResult) => {
  if (!text) throw new Error(`${what}: no text came back`);
  console.log(`${what}\n  ${text.trim().replace(/\s+/g, " ").slice(0, 160)}\n  ${r.servedModel}, first word ${Math.round(r.clientTtftMs!)} ms, all ${Math.round(r.totalMs)} ms, ${r.cachedPromptTokens} of ${r.promptTokens} from the cache, ${r.completionTokens} written`);
};
const system = `You are a terse assistant.\n${"Background line for the prompt cache test. ".repeat(400)}${SESSION_PATH}- They asked for short answers.\n`;
const twice = async (role: "live" | "answer") => {
  for (const user of ["Say hello in one short sentence.", "Say goodbye in one short sentence."]) said(role, await callModel({ role, system, user, affinityKey: "smoke" }));
};
const widget = async () => {
  const made = await callModel({ role: "board", isCareful: true, system: `You write one widget for a student.\n\n${WIDGET_KIT_MD}`, user: "A quiz with two questions about why the sky is blue.", schema: jobSchema("quiz"), affinityKey: "smoke" });
  said("widget", made);
  const { data } = widgetSpecSchema.parse(JSON.parse(made.text));
  if (!Object.keys(data as object).length) throw new Error("the widget came back empty");
};
const look = async () => {
  const red = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#d11" } }).png().toBuffer();
  said("picture", await callModel({ role: "router", system: "You say what you see.", user: "Which colour is this? One word.", picture: `data:image/png;base64,${red.toString("base64")}`, affinityKey: "smoke" }));
};
const failed = (await Promise.allSettled([twice("live"), twice("answer"), widget(), look()])).flatMap((r) => (r.status === "rejected" ? [(r.reason as Error).message] : []));
console.log(failed.length ? `\nNot right:\n${failed.map((f) => `- ${f}`).join("\n")}` : "\nAll of it works.");
process.exit(failed.length ? 1 : 0);
