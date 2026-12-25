// The pages about the person themselves, each under its own name: from the account, and at the foot of the outside pages.
import { WORDS as LIBRARY } from "@/app/library/words";
import { WORDS as PRIVACY } from "@/app/privacy/words";
import { WORDS as RECALL } from "@/app/recall/words";

export const THEIRS = [
  { href: "/recall", label: RECALL.title },
  { href: "/library", label: LIBRARY.title },
  { href: "/privacy", label: PRIVACY.link },
];
