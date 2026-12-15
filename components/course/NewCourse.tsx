"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { copy } from "@/lib/copy";
import type { Course } from "@/lib/types";
import { api, BoardButton } from "./ui";


export function NewCourse() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");

  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const title = String(new FormData(e.currentTarget).get("title") ?? "").trim();
    if (!title) return;
    setState("sending");
    try {
      const course = await api<Course>("/api/courses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) });
      router.push(`/courses/${course.id}`);
    } catch {
      setState("failed");
    }
  };

  return (
    <form onSubmit={create} aria-labelledby="new-course">
      <h2 id="new-course" className="text-lg font-semibold">{copy.home.newCourse}</h2>
      <div className="mt-3 flex flex-wrap gap-3">
        <label className="min-w-60 flex-1">
          <span className="sr-only">{copy.home.courseName}</span>
          <input name="title" required maxLength={120} autoComplete="off" placeholder={copy.home.courseName}
            className="h-11 w-full rounded-md border border-board-line bg-board-2 px-4 text-base text-chalk placeholder:text-chalk-dim" />
        </label>
        <BoardButton type="submit" disabled={state === "sending"}>{copy.home.create}</BoardButton>
      </div>
      {state === "failed" && <p role="alert" className="mt-3 text-[15px]">{copy.home.createFailed}</p>}
    </form>
  );
}
