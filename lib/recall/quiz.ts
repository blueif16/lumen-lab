// The questions on a quiz slide, read out of its HTML: a move in a quiz only says which option was picked. The shapes are the
// kit's own (lib/slide-kit/templates.ts): `pop_quiz` (<h3> and a list) and `check_question` (.question and <details>).
import { parseFragment, type DefaultTreeAdapterTypes as Tree } from "parse5";
import type { Question } from "./store";

type El = Tree.Element;
const isEl = (n: Tree.ChildNode): n is El => "tagName" in n;
const kids = (n: Tree.ParentNode): El[] => n.childNodes.filter(isEl);
const all = (n: Tree.ParentNode, is: (e: El) => boolean): El[] => kids(n).flatMap((e) => [...(is(e) ? [e] : []), ...all(e, is)]);
const hasClass = (e: El, name: string) => !!e.attrs.find((a) => a.name === "class")?.value.split(/\s+/).includes(name);
const textOf = (n: Tree.ChildNode): string => ("value" in n ? n.value : "childNodes" in n ? n.childNodes.map(textOf).join("") : "").replace(/\s+/g, " ");
const words = (e: El | undefined) => (e ? textOf(e).trim() : "");

export function questionsOf(html: string): Question[] {
  const root = parseFragment(html);
  const options = (items: El[], label: string) => items.map((li) => ({
    label: words(all(li, (e) => e.tagName === label)[0]), right: hasClass(li, "right"), reply: words(all(li, (e) => e.tagName === "p")[0]),
  }));
  const popped = all(root, (e) => e.tagName === "li" && kids(e).some((k) => k.tagName === "h3")).map((li) => ({
    text: words(kids(li).find((k) => k.tagName === "h3")), options: options(all(li, (e) => e.tagName === "li"), "b"),
  }));
  const asked = all(root, (e) => hasClass(e, "question"))[0];
  const check = asked ? [{ text: words(asked), options: options(all(root, (e) => e.tagName === "details"), "summary") }] : [];
  return [...popped, ...check].filter((q) => q.text && q.options.some((o) => o.right) && q.options.length > 1);
}

/** The question this option belongs to. null when none has it, or more than one: then nobody can say which was meant. */
export function questionWith(html: string, item: string, right: boolean): Question | null {
  const said = item.replace(/\s+/g, " ").trim();
  const found = questionsOf(html).filter((q) => q.options.some((o) => o.right === right && o.label.slice(0, 200) === said));
  return found.length === 1 ? found[0] : null;
}
