import { customAlphabet } from "nanoid";
const make = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 12);
/** newId("n") → "n_4k2j…". Never put these in a prompt; use labels there. */
export const newId = (prefix: "c" | "sl" | "s" | "n" | "e" | "a" | "call" | "pic" | "l" | "u") => `${prefix}_${make()}`;
