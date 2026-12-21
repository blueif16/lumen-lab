// Puts a fake course into the database, the way ingestion would leave it.
import { courses, db, packs, slides } from "../../lib/db";
import { renderPack } from "../../lib/ingest/pack";
import { GENERATION_RULES_MD } from "../../lib/prompts/generation-rules";
import { DEFAULT_TOKENS, type Pack, type PackJson } from "../../lib/types";
import type { FakeCourse } from "./courses";

export async function seedCourse(id: string, course: FakeCourse, templates: string): Promise<Pack> {
  const textOf = (s: FakeCourse["slides"][number]) => s.shapes.map((x) => x.text).filter(Boolean).join("\n");
  await db.insert(courses).values({ id, title: course.title, latestPackVersion: 1, createdAt: 1 });
  for (const [i, s] of course.slides.entries()) {
    await db.insert(slides).values({
      id: `${id}-slide-${i + 1}`, courseId: id, order: i + 1, sourceKind: "html", srcPath: "", status: "ready", title: s.title,
      html: `<!doctype html><h1>${s.title}</h1>`, shapes: s.shapes, text: textOf(s), notes: s.notes, digest: s.digest,
    });
  }
  const json: PackJson = {
    courseTitle: course.title, style: DEFAULT_TOKENS, styleFrozen: true, templates, rules: GENERATION_RULES_MD,
    records: course.slides.map((s, i) => ({ order: i + 1, digest: s.digest, text: textOf(s) })), summary: course.summary,
  };
  const markdown = renderPack(json);
  const pack = { courseId: id, version: 1, json, markdown, tokenEstimate: Math.round(markdown.length / 4) };
  await db.insert(packs).values(pack);
  return pack;
}
