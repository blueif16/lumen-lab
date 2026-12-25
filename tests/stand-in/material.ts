// What the stand-in model (scripts/stand-in-model.ts) answers when a course is made from a document: a plan whose units
// follow the document's own headings, with their pages, and slides that say their point and name their page. So an upload
// runs to its lesson, and what is on a slide can be held against the page it names. Written by rules, not by reading.
const field = (user: string, name: string) => new RegExp(`"${name}": "((?:[^"\\\\]|\\\\.)*)"`).exec(user)?.[1]?.replace(/\\"/g, '"') ?? "";
const escape = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const languageOf = (text: string) => (/\p{Script=Han}/u.test(text.slice(0, 600)) ? "zh" : (text.match(/\b(der|die|und|das|ist|nicht)\b/gi)?.length ?? 0) > 12 ? "de" : "en");
const short = (s: string, words: number, letters: number) => s.replace(/\s+/g, " ").trim().split(" ").slice(0, words).join(" ").slice(0, letters).trim();

function brief(user: string) {
  const [, name = "A document"] = /named "([^"]+)"/.exec(user) ?? [];
  return { teachable: true, title: short(name, 12, 60), audience: "adults new to the topic", language: languageOf(user.split("Its start:")[1] ?? ""), searches: [] };
}

/** Each part of the material: its heading, the page it is on and what it says first. */
function parts(material: string) {
  const out: { title: string; page: number | null; text: string }[] = [];
  let page: number | null = null;
  for (const block of material.split(/\n{2,}/)) {
    const mark = /^\[Page (\d+)\]$/.exec(block);
    const head = /^#{2,4} (.+)$/.exec(block);
    if (mark) page = Number(mark[1]);
    else if (head) out.push({ title: short(head[1], 10, 60), page, text: "" });
    else if (out.length && !out.at(-1)!.text && /\p{L}{3}|\p{Script=Han}/u.test(block) && !/^\[/.test(block)) out.at(-1)!.text = block;
  }
  const seen = new Set<string>();
  return out.filter((p) => p.text && !seen.has(p.title.toLowerCase()) && !!seen.add(p.title.toLowerCase()));
}

function plan(user: string) {
  const units = Number(/"units": (\d+)/.exec(user)?.[1] ?? 2);
  const all = parts(user.split("The material:\n\n")[1] ?? "");
  while (all.length < units * 2) all.push({ title: `Part ${all.length + 1} of the document`, page: null, text: "The stand-in found no heading for this part." });
  const each = Math.min(4, Math.floor(all.length / units));
  return {
    units: Array.from({ length: units }, (_, i) => {
      const from = Math.floor((i * all.length) / units);
      const own = all.slice(from, from + each);
      return {
        title: short(own[0].title, 8, 50), about: `You can say what the document tells about ${short(own[0].title, 8, 50)}.`,
        sections: own.map((p) => ({ title: p.title, point: `${short(p.text, 28, 260)}${p.page ? ` (p. ${p.page})` : ""}`, template: "concept_bullets" })),
      };
    }),
    used: [1],
  };
}

/** null for anything but a document's brief and plan: the stand-in plans no course on a topic. */
const mapPlan = (user: string) => (user.includes("\nThe material:\n\n") ? plan(user) : user.includes("The student brought") ? brief(user) : null);

function mapSlide(user: string) {
  const [title, point] = [field(user, "title"), field(user, "point")];
  if (!title || !point) return null;
  const page = /\(p\. (\d+)\)$/.exec(point)?.[1];
  const said = point.replace(/ \(p\. \d+\)$/, "").split(/(?<=[.!?。])\s*/).filter(Boolean).slice(0, 3);
  return `<section data-slide class="concept_bullets" lang="${/course's language \("(\w+)"\)/.exec(user)?.[1] ?? "en"}">
<h1>${escape(title)}</h1>
<ul>${said.map((s) => `<li>${escape(s)}</li>`).join("")}<li>The stand-in wrote this slide.</li></ul>
${page ? `<p class="source">Source: the document, p. ${page}</p>` : ""}
<!-- summary: ${escape(title)} -->
</section>`;
}

/** It can't see, so it gives back the words that were read from the page, or says where the page's words would stand. */
const page = (user: string) => {
  const n = /^Page (\d+) of/m.exec(user)?.[1] ?? "?";
  const words = /<<<\n([\s\S]*)\n>>>/.exec(user)?.[1];
  if (user.includes("one [Drawing: …] for each")) return `[Drawing: the stand-in was shown a drawing on page ${n}]`;
  return words ?? `## Page ${n}, which is a picture\n\nThe stand-in was shown page ${n} as a picture. With the model back, its words would stand here.`;
};

export const materialAnswers: Record<string, (user: string) => unknown> = { map_plan: mapPlan, map_slide: mapSlide, page };
