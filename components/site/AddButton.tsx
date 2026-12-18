"use client";
// Adds a library course to My courses and opens it there, where its slides are read like an upload.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, BoardButton } from "@/components/course/ui";
import { copy } from "@/lib/copy";

export function AddButton({ slug }: { slug: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "adding" | "failed">("idle");
  const add = async () => {
    setState("adding");
    try {
      const { id } = await api<{ id: string }>(`/api/catalog/${slug}`, { method: "POST" });
      router.push(`/courses/${id}`);
    } catch {
      setState("failed");
    }
  };
  return (
    <div>
      <BoardButton onClick={add} disabled={state === "adding"} className="h-12 px-6 text-base">{state === "adding" ? copy.explore.adding : copy.explore.add}</BoardButton>
      {state === "failed" && <p role="alert" className="mt-3 text-[15px]">{copy.explore.addFailed}</p>}
    </div>
  );
}
