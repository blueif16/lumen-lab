// Library courses: opening one, for the course cards on /courses, and waiting for its slides, for the tour.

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

/** Puts a library course in their courses; the first time anyone does, its slides are read. Gives the course's id. */
export async function addFromLibrary(slug: string): Promise<string> {
  const res = await fetch(`/api/catalog/${slug}`, { method: "POST" });
  if (!res.ok) throw new Error(String(res.status));
  return ((await res.json()) as { id: string }).id;
}
