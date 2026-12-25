// Which company runs the language model: Claude, unless MODEL_PROVIDER is "fireworks".
import { claudeApi } from "./claude";
import { fireworks } from "./fireworks";
import type { Provider } from "./types";

export const provider = (): Provider => (process.env.MODEL_PROVIDER === "fireworks" ? fireworks : claudeApi);
