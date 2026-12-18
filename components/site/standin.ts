// STAND-IN: delete this file, and the lines in ./api.ts that name it, once the course-map pipeline and the accounts are
// merged. It answers in the shapes of lib/roadmap/types.ts and lib/account/types.ts from inside the browser, so the pages
// can be built and seen before their routes exist. Nothing here is a model call; the course maps it makes are placeholders.
import { CATALOG, hasSlides } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import type { Me } from "@/lib/account/types";
import type { CourseMap, SearchHit, SearchResult, Unit } from "@/lib/roadmap/types";

const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 1);
const STOP = new Set(["the", "and", "of", "to", "in", "on", "an", "is", "it", "how", "what", "why", "with", "for", "you", "your", "one", "at", "by", "a", "i", "me", "learn", "about"]);

/** 0..1: how many of the typed words appear in the text, a whole word counting more than the start of one. */
export function closeness(query: string, title: string, text: string): number {
  const q = words(query).filter((w) => !STOP.has(w));
  if (!q.length) return 0;
  const t = new Set(words(title));
  const all = words(`${title} ${text}`);
  let got = 0;
  for (const w of q) {
    if (t.has(w)) got += 1;
    else if (all.includes(w)) got += 0.8;
    else if (w.length >= 4 && all.some((x) => x.startsWith(w.slice(0, Math.max(4, w.length - 2))))) got += 0.55;
  }
  return Math.min(1, got / q.length);
}

export async function search(q: string): Promise<SearchResult> {
  const courses = (await (await fetch("/api/courses")).json()) as { id: string; title: string; slideCount: number; catalog: string | null; titles: string[] }[];
  const fromCatalog = new Set(courses.map((c) => c.catalog).filter(Boolean));
  const hits: SearchHit[] = [
    ...courses.map((c) => {
      const entry = CATALOG.find((e) => e.slug === c.catalog);
      return {
        kind: "course" as const, id: c.id, title: c.title, about: entry?.about ?? c.titles.slice(0, 3).join(". "), subject: entry?.subject ?? null,
        slides: c.slideCount, score: closeness(q, c.title, `${c.titles.join(" ")} ${entry?.about ?? ""}`), href: `/courses/${c.id}`,
      };
    }),
    ...CATALOG.filter((e) => !fromCatalog.has(e.slug)).map((e) => ({
      kind: "catalog" as const, id: e.slug, title: e.title, about: e.about, subject: e.subject, slides: hasSlides(e) ? e.topics.length : 0,
      score: closeness(q, e.title, `${e.about} ${e.topics.join(" ")} ${copy.explore.subjects[e.subject]}`), href: `/explore/${e.slug}`,
    })),
  ].filter((h) => h.score > 0.3).sort((a, b) => b.score - a.score).slice(0, 6);
  return { query: q, hits, close: hits.some((h) => h.score >= 0.6) };
}

// Course maps, kept in this browser. They move through their states on a clock, as the real ones would.
const MAP_KEY = (id: string) => `learnease.standin.map.${id}`;
const PLAN_S = 5, MAKE_S = 30, DAY = 24 * 3600 * 1000;

export async function planMap(topic: string): Promise<{ courseId: string }> {
  const res = await fetch("/api/courses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: topic.slice(0, 120) }) });
  if (!res.ok) throw new Error(String(res.status));
  const { id } = (await res.json()) as { id: string };
  localStorage.setItem(MAP_KEY(id), JSON.stringify({ topic, createdAt: Date.now() }));
  return { courseId: id };
}

const PLAN = [
  { title: (t: string) => `What ${t} is`, sections: ["The question it answers", "A first example", "The words you'll need", "What it is not", "A picture of the whole", "Check yourself"] },
  { title: () => "The ideas underneath", sections: ["Where it comes from", "The first idea", "The second idea", "How they fit"] },
  { title: () => "How it works, step by step", sections: ["Step one", "Step two", "A worked example", "Common mistakes"] },
  { title: () => "Where you meet it", sections: ["In everyday life", "In science and work", "A case to study"] },
  { title: () => "Putting it together", sections: ["Everything on one page", "A harder example", "Questions to test yourself"] },
];

export function getMap(courseId: string): CourseMap | null {
  const raw = localStorage.getItem(MAP_KEY(courseId));
  if (!raw) return null;
  const { topic, createdAt } = JSON.parse(raw) as { topic: string; createdAt: number };
  // For screenshots: ?standin=planning|making|ready forces a state.
  const forced = new URLSearchParams(location.search).get("standin");
  const age = forced === "planning" ? 1 : forced === "making" ? (PLAN_S + MAKE_S * 0.45) * 1000 : forced === "ready" ? (PLAN_S + MAKE_S + 1) * 1000 : Date.now() - createdAt;
  const s = age / 1000;
  const sources = [
    { title: `${topic}, Wikipedia`, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(topic.replace(/\s+/g, "_"))}` },
    { title: "Simple English Wikipedia", url: `https://simple.wikipedia.org/wiki/${encodeURIComponent(topic.replace(/\s+/g, "_"))}` },
  ];
  if (s < PLAN_S) return { courseId, topic, status: "planning", units: [], sources: [], createdAt };
  const done = Math.min(1, (s - PLAN_S) / MAKE_S);
  const units: Unit[] = PLAN.map((u, i) => ({
    n: i + 1, title: u.title(topic), about: i === 0 ? `You'll be able to say in your own words what ${topic} is, and spot it in an example.` : `The next part of ${topic}, made one day after the one before.`,
    sections: u.sections, slideIds: [],
    status: i > 0 ? "planned" : done < 1 ? "making" : "ready",
    opensAt: i === 0 ? null : createdAt + i * DAY,
    ...(i === 0 && done < 1 ? { progress: { done, note: done < 0.2 ? "Reading the material" : `Writing slide ${Math.min(6, 1 + Math.floor(done * 6))} of 6` } } : {}),
  }));
  return { courseId, topic, status: "ready", units, sources, createdAt };
}

// The person, kept in this browser.
const ME_KEY = "learnease.standin.me";
const COLORS = ["#e2b65c", "#e5533a", "#8fc1a9", "#7fa3e0", "#d98aa6", "#f3f0e8"];
const guest = (): Me => ({ id: `g_${Math.random().toString(36).slice(2, 10)}`, name: null, email: null, avatar: { color: COLORS[Math.floor(Math.random() * COLORS.length)], preset: null }, guest: true });
const save = (me: Me) => { localStorage.setItem(ME_KEY, JSON.stringify(me)); return me; };

export function me(): Me {
  const raw = localStorage.getItem(ME_KEY);
  return raw ? (JSON.parse(raw) as Me) : save(guest());
}
export const signUp = (name: string, email: string) => save({ ...me(), name, email, guest: false });
export const signIn = (email: string) => save({ ...me(), email, name: me().name ?? email.split("@")[0], guest: false });
export const signOut = () => save(guest());
export const updateMe = (change: Partial<Pick<Me, "name" | "avatar">>) => save({ ...me(), ...change });
