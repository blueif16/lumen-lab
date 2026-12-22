// From a library course to a lesson in it, for the tour and the course cards on /courses.

/** A course added from the library has its slides read first; a lesson can start once they're done (CourseDetail.ready). */
export async function untilReady(id: string, waiting: () => void) {
  for (let tries = 0; tries < 160; tries++) {
    const res = await fetch(`/api/courses/${id}`, { cache: "no-store" });
    if (res.ok && ((await res.json()) as { ready: boolean }).ready) return;
    if (tries === 0) waiting();
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("the course never got ready");
}

const made = async (res: Response) => {
  if (!res.ok) throw new Error(String(res.status));
  return ((await res.json()) as { id: string }).id;
};

/** Puts a library course in their courses and starts a lesson in it. Gives the lesson's id. */
export async function startFromLibrary(slug: string, waiting: () => void): Promise<string> {
  const courseId = await made(await fetch(`/api/catalog/${slug}`, { method: "POST" }));
  await untilReady(courseId, waiting);
  return made(await fetch("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courseId }) }));
}
