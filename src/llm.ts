import OpenAI from "openai";

const apiKey = process.env.FIREWORKS_API_KEY;
if (!apiKey) throw new Error("FIREWORKS_API_KEY is not set (see .env.example)");

// Fireworks speaks the OpenAI chat completions API. Server-side only: never import this from browser code.
export const llm = new OpenAI({
  apiKey,
  baseURL: "https://api.fireworks.ai/inference/v1",
});

// "auto" is Fireworks' Nexus router: it picks a model per user turn (the response's `model` says which).
// Our key's plan rejects pinned open models such as glm-5p3-flash with a 403.
export const MODEL = process.env.FIREWORKS_MODEL || "auto";
