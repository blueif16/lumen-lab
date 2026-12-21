// The image step of the board's job route (POST /api/boards/:id/jobs/:jobId): an image widget with no asset yet is made by
// resolveImage, with no model thread, and its progress, the widget and the end go out as JobStreamEvents.
import type { JobStreamEvent, WidgetSpec } from "../board/types";
import { resolveImage, type ResolveContext } from "./resolve";
import { ImageError } from "./service";

/** Sends what happens to one image widget. Never throws: a failure is a `failed` event with the line he is told. */
export async function runImageJob(id: string, spec: WidgetSpec, ctx: ResolveContext, send: (e: JobStreamEvent) => void): Promise<WidgetSpec | null> {
  send({ type: "progress", id, job: { state: "writing", stage: "drawing", attempts: 1 }, title: spec.title });
  try {
    const widget = await resolveImage(spec, ctx);
    send({ type: "widget", id, widget });
    return widget;
  } catch (e) {
    send({ type: "failed", id, error: e instanceof ImageError ? e.message : "The picture couldn't be made." });
    return null;
  } finally {
    send({ type: "done", id });
  }
}
