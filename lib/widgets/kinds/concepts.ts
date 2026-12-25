// The widget kind "concepts": a map of ideas. Ideas in boxes and the named links between them ("gives off", "is part of"),
// laid out by the kit. It can grow idea by idea while he talks; some of its words, or whole links, can be left for the
// student to find. Everything about it on the server's side is in this file; its frame is public/widget-frame/concepts.js
// and concepts.css, and docs/design/concepts.md says what was decided.
import { z } from "zod";
import type { WidgetSpec } from "../../board/types";
import type { Kind } from "./kind";

export const CONCEPTS_LIMITS = { ideas: [3, 16], links: 24, find: 3, not: 3, id: 16, name: 60, says: 40, line: 240, question: 160 } as const;
const L = CONCEPTS_LIMITS;

/** What the map keeps and offers by itself. An idea can't have one of these as its id, since he sets an idea by its id. */
const STATE = ["shown", "ideas", "places", "filled", "right", "mistakes", "looking", "link", "done"] as const;
const SWITCHES = ["all", "link_holds"] as const;
const BUTTONS = ["next", "ask", "fill", "clear"] as const;
const TAKEN = new Set<string>([...STATE, ...SWITCHES, ...BUTTONS, "draw"]);

const text = (max: number) => z.string({ error: "a text" }).trim().min(1, "can't be empty").max(max, `at most ${max} characters`);
const line = text(L.line).nullish().transform((t) => t ?? null);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Two texts that say the same to a reader. */
const same = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** The wrong words of a place left open, each with why: {"needs": "…"}, or a list of {"text", "why"}. */
const wrong = (max: number) =>
  z
    .unknown()
    .default([])
    .transform((v) => {
      if (v === null || v === undefined) return [];
      if (isObject(v)) return Object.entries(v).map(([t, why]) => ({ text: t, why }));
      return Array.isArray(v) ? v.map((o) => (isObject(o) ? { text: o.text ?? o.says ?? o.name, why: o.why } : o)) : v;
    })
    .pipe(
      z
        .array(z.object({ text: text(max), why: text(L.line) }, { error: 'a wrong word with why it doesn\'t hold here: {"needs": "…"}' }), { error: 'the wrong words, each with why it doesn\'t hold here: {"needs": "…"}' })
        .max(L.not, `at most ${L.not} wrong words`),
    );

const idea = z.preprocess(
  (v) => (typeof v === "string" ? { name: v } : v),
  z.object({
    id: z.string({ error: "a text" }).trim().regex(/^[A-Za-z_][A-Za-z0-9_]{0,15}$/, `an id is a short name of letters, digits and _, up to ${L.id}, such as "yeast"`).nullish(),
    name: text(L.name),
    about: line,
    example: line,
    not: wrong(L.name),
  }),
);
const link = z.object({
  from: text(L.name),
  to: text(L.name),
  says: text(L.says),
  why: line,
  not: wrong(L.says),
  /** Not on the map until they draw it. The question it answers; "" for the frame's own. */
  find: z.union([z.boolean(), text(L.question)], { error: "the question they answer by drawing this link" }).nullish().transform((f) => (f === true ? "" : f || null)),
});

/** An id made from a name: "The loaf rises" → the_loaf_rises. Nothing usable in it (another script): "". */
const slug = (name: string) => {
  const s = name.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, " ").trim().toLowerCase().replace(/ /g, "_").slice(0, L.id).replace(/_+$/, "");
  return /^[a-z_]/.test(s) ? s : "";
};

export const conceptsDataSchema = z
  .object({
    ideas: z.array(idea).min(L.ideas[0], `${L.ideas[0]} to ${L.ideas[1]} ideas`).max(L.ideas[1], `${L.ideas[0]} to ${L.ideas[1]} ideas`),
    links: z.array(link).min(1, "a map needs links between its ideas").max(L.links, `at most ${L.links} links`),
    start: z.number({ error: "how many ideas are there at first" }).nullish(),
    end: line,
  })
  .transform((data, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });

    // Each idea gets an id of its own; links may name an idea by its id or by its name.
    const used = new Set<string>();
    const byWord = new Map<string, string>();
    const ideas = data.ideas.map((it, i) => {
      if (it.id && used.has(it.id)) issue(["ideas", i, "id"], `"${it.id}" is used twice`);
      const wish = it.id || slug(it.name) || `idea${i + 1}`;
      let id = wish;
      for (let n = 2; TAKEN.has(id) || used.has(id); n++) id = `${wish.slice(0, L.id - 3)}_${n}`;
      used.add(id);
      return { ...it, id };
    });
    for (const [key, of] of [["name", (x: (typeof ideas)[number]) => x.name], ["id", (x: (typeof ideas)[number], i: number) => data.ideas[i].id ?? x.id]] as const) {
      ideas.forEach((x, i) => {
        const word = same(of(x, i));
        if (key === "name" && byWord.has(word)) issue(["ideas", i, "name"], "two ideas have the same name");
        byWord.set(word, x.id);
      });
    }

    const pairs = new Map<string, number>();
    const links = data.links.map((l, i) => {
      const [from, to] = (["from", "to"] as const).map((end) => {
        const id = byWord.get(same(l[end]));
        if (!id) issue(["links", i, end], `there is no idea "${l[end]}"; there are ${ideas.map((x) => x.id).join(", ")}`);
        return id ?? "";
      });
      if (from && from === to) issue(["links", i], "a link goes from one idea to another, not back to the same one");
      if (from && pairs.has(`${from} ${to}`)) issue(["links", i], `${from} and ${to} are already joined this way; say both in one link, or leave one out`);
      pairs.set(`${from} ${to}`, i);
      return { ...l, from, to };
    });
    links.forEach((l, i) => {
      if (l.find !== null && pairs.has(`${l.to} ${l.from}`)) issue(["links", i, "find"], "these two are joined the other way as well, so there is nothing to find");
    });
    if (links.filter((l) => l.find !== null).length > L.find) issue(["links"], `at most ${L.find} links with "find"`);
    ideas.forEach((x, i) => {
      if (!links.some((l) => l.from === x.id || l.to === x.id)) issue(["ideas", i], `"${x.name}" is joined to nothing: add a link to it, or leave it out`);
    });
    // The words of an open place: the right one is among them once, however he wrote them.
    const open = (path: (string | number)[], right: string, not: { text: string }[]) => {
      const seen = new Set([same(right)]);
      not.forEach((o) => {
        if (seen.has(same(o.text))) issue([...path, "not"], `"${o.text}" is there twice, or is the right one`);
        seen.add(same(o.text));
      });
    };
    ideas.forEach((x, i) => open(["ideas", i], x.name, x.not));
    links.forEach((l, i) => open(["links", i], l.says, l.not));

    const start = Math.round(Math.min(ideas.length, Math.max(1, data.start ?? ideas.length)));
    return { ideas, links, start, end: data.end };
  });
export type ConceptsData = z.infer<typeof conceptsDataSchema>;

const guide = `### concepts
A map of 3 to 16 ideas in boxes and up to 24 named links between them. Make one when how things hang together is the lesson: what causes what, what something is made of, all that belongs to one idea. The page lays it out: along the links from top to bottom or left to right, in rows for a long chain, around one idea, or in a ring for a cycle.

- \`ideas\`: \`id\` (a short name for the links and for you: letters, digits and _), \`name\` (a few words, up to 60 characters) and, if there is more to say, \`about\` (one sentence) and \`example\`, which open when they press the idea.
- \`links\`: \`from\`, \`to\` and \`says\` (up to 40 characters), so that the three read as a sentence: yeast *gives off* gas. \`why\`, one sentence on why it holds, may be left out. The map reads along the links, so start from the cause or from the whole.
- \`"not": {"wrong word": "why it doesn't hold here"}\` with 1 to 3 wrong words, on a link or an idea, leaves its \`says\` or \`name\` open: they choose between it and these. Take words a beginner would really pick, that read well in the sentence and are clearly wrong there, and don't give the right one away anywhere else on the map. One to four open places are enough.
- \`"find": "a question"\` on a link keeps it off the map until they draw it themselves, from one idea to another. The map knows it when they do, also the wrong way round.
- \`start\`: how many ideas are there at first, in the order you list them; all if left out. Give 1 or 2 when you want to build the map while you talk. \`end\`: the one sentence the finished map says, shown when all open places are filled.

\`\`\`json
{"kind": "concepts", "title": "Why bread rises", "data": {"ideas": [
    {"id": "yeast", "name": "Yeast", "about": "A living fungus, so small that a packet holds billions.", "example": "The dry grains wake up in warm water."},
    {"id": "sugar", "name": "Sugar in the flour"}, {"id": "gas", "name": "Gas bubbles"}, {"id": "loaf", "name": "The loaf rises"}],
  "links": [
    {"from": "yeast", "to": "sugar", "says": "eats"}, {"from": "gas", "to": "loaf", "says": "pushes up"},
    {"from": "yeast", "to": "gas", "says": "gives off", "why": "The gas is what is left over when yeast has eaten.", "not": {"needs": "Yeast lives without the gas. It makes it.", "is made of": "Yeast is a living thing. The gas comes out of it."}}],
  "end": "Yeast eats sugar and gives off the gas that lifts the loaf."}, "marks": []}
\`\`\`

- State: \`shown\` of \`ideas\`, \`filled\` of \`places\`, \`right\` (at the first try), \`mistakes\` (what they picked wrongly), \`looking\` (what they have open), \`link\` (what they last said in words of their own) and \`done\`. Its mark \`done\` fires when all places are filled.
- \`call\`: \`next\` brings the next idea with its links, \`open_yeast\` opens an idea, \`ask\` opens the next open place for them, \`fill\` fills it in yourself, \`clear\` closes what's open and puts the light out. \`set {"yeast": true}\` brings an idea if it isn't there and lights it up; two set in one go light up the way from the first to the second. \`set {"all": true}\` brings them all. Point at an idea by its id, at a link as \`yeast-gas\`.
- They can always draw a link of their own and name it. If the map doesn't have it, or says it in other words, the mark \`link\` tells you what they claim, and the map leaves the judging to you: say whether it holds and why, and \`set {"link_holds": true}\` or false. True turns it green; false takes it off, or counts their word as a miss.`;

export const concepts: Kind = {
  schema: conceptsDataSchema,
  guide,
  state: STATE,
  marks: ["done", "link"],
  offers: (spec: WidgetSpec) => {
    const { ideas = [] } = spec.data as Partial<ConceptsData>;
    return {
      settable: Object.fromEntries([...ideas.map((x) => x.id), ...SWITCHES].map((name) => [name, { type: "boolean" as const }])),
      actions: [...BUTTONS, ...ideas.filter((x) => x.about || x.example || x.not?.length).map((x) => `open_${x.id}`)],
    };
  },
};
