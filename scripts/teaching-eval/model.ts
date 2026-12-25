// The student's and the judge's calls, through lib/fireworks.ts. They borrow two roles whose limits fit: `digest` (700 tokens)
// for the student and `course_summary` (2,000 tokens) for the judge.
const { callModel } = await import("../../lib/fireworks");

export interface Used { who: "student" | "judge"; model: string; prompt: number; cached: number; written: number }
export const used: Used[] = [];

/** One JSON reply. Asks once more if it can't be read. */
export async function askJson<T>(who: Used["who"], key: string, system: string, user: string, schema: Record<string, unknown>): Promise<T> {
  for (let n = 0; ; n++) {
    const { text, record: r } = await callModel({ role: who === "student" ? "digest" : "course_summary", system, user, schema, affinityKey: key });
    used.push({ who, model: r.servedModel ?? "", prompt: r.promptTokens ?? 0, cached: r.cachedPromptTokens ?? 0, written: r.completionTokens ?? 0 });
    try {
      return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as T;
    } catch {
      if (n) throw new Error(`the ${who} didn't reply with JSON: ${text.slice(0, 200)}`);
    }
  }
}
export const object = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
