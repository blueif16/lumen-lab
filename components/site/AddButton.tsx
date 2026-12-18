"use client";
// Adds a library course to My courses and opens it there, where its slides are read like an upload.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/components/course/ui";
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
      <button type="button" onClick={add} disabled={state === "adding"} className="leaf inline-flex h-12 cursor-pointer items-center rounded-full px-7 text-[16px] font-semibold text-navy disabled:cursor-default">
        {state === "adding" ? copy.explore.adding : copy.explore.add}
      </button>
      {state === "failed" && <p role="alert" className="mt-3 text-[15px] text-byrne-red-ink">{copy.explore.addFailed}</p>}
    </div>
  );
}
