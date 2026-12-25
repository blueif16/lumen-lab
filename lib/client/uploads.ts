// Sending a course's files: as a form to our uploads route, or, when the server keeps files in the bucket, each file
// straight to the bucket and then their places to the route (Vercel takes request bodies up to 4.5 MB, a deck may be
// 150 MB). The server says which (POST /api/courses/:id/uploads/sign). Browser only.
import type { SignedUploads } from "@/app/api/courses/[id]/uploads/sign/route";
import type { SignedDocument } from "@/app/api/maps/document/sign/route";

/**
 * Sends the files, in this order, and answers as POST /api/courses/:id/uploads does: `{slideIds, skipped}`, or an ApiError.
 * A file the bucket didn't take comes back among the skipped.
 */
export async function sendCourseFiles(courseId: string, files: File[]): Promise<Response> {
  const route = `/api/courses/${courseId}/uploads`;
  const sign = await fetch(`${route}/sign`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ files: files.map((f) => ({ name: f.name, size: f.size })) }),
  });
  if (!sign.ok) return sign;
  const { uploads, skipped } = (await sign.json()) as SignedUploads;
  if (!uploads) {
    const form = new FormData();
    for (const f of files) form.append("files", f);
    return fetch(route, { method: "POST", body: form });
  }
  const puts = await Promise.all(uploads.map(({ i, url }) => fetch(url, { method: "PUT", body: files[i], headers: { "content-type": files[i].type || "application/octet-stream" } }).catch(() => null)));
  // Not one of them got an answer, so it's not about the files. The page says so, as when fetch itself fails (whyNot in components/course/ui.tsx).
  if (uploads.length && puts.every((p) => p === null)) throw new TypeError("The files didn't get through.");
  const went = uploads.filter((_, i) => puts[i]?.ok);
  const lost = [...skipped, ...uploads.filter((_, i) => !puts[i]?.ok).map((u) => u.name)];
  if (!went.length) return Response.json({ slideIds: [], skipped: lost }, { status: 415 });
  const res = await fetch(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ staged: went.map(({ name, path }) => ({ name, path })) }) });
  const body = (await res.json().catch(() => null)) as { slideIds?: string[]; skipped?: string[] } | null;
  if (!body?.skipped) return Response.json(body, { status: res.status });
  return Response.json({ ...body, skipped: [...lost, ...body.skipped] }, { status: res.status });
}

/**
 * Sends a document to make a course from, and answers as POST /api/maps/document does: 201 `{courseId}`, or an ApiError (429
 * NotToday past the daily limit). Straight to the bucket first when the server keeps files there, as for course files.
 * `title`: only what the student typed, "" when they left the name to us.
 */
export async function sendDocument(file: File, title: string): Promise<Response> {
  const route = "/api/maps/document";
  const sign = await fetch(`${route}/sign`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: file.name, size: file.size }) });
  if (!sign.ok) return sign;
  const { upload } = (await sign.json()) as SignedDocument;
  if (!upload) {
    const form = new FormData();
    form.append("file", file);
    if (title) form.append("title", title);
    return fetch(route, { method: "POST", body: form });
  }
  const put = await fetch(upload.url, { method: "PUT", body: file, headers: { "content-type": file.type || "application/octet-stream" } });
  if (!put.ok) return Response.json({ error: undefined }, { status: 502 });
  return fetch(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ staged: { path: upload.path, name: file.name }, ...(title && { title }) }) });
}
