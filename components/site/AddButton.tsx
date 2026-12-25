"use client";
// Adds a library course to My courses and opens it there, where its slides are read like an upload.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, whyNot } from "@/components/course/ui";
import { copy } from "@/lib/copy";

export function AddButton({ slug }: { slug: string }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const add = async () => {
    setAdding(true);
    setWhy(null);
    try {
      const { id } = await api<{ id: string }>(`/api/catalog/${slug}`, { method: "POST" });
      router.push(`/courses/${id}`);
    } catch (e) {
      setWhy(whyNot(e, copy.explore.addFailed));
      setAdding(false);
    }
  };
  return (
    <div>
      <button type="button" onClick={add} disabled={adding} className="leaf inline-flex h-12 cursor-pointer items-center rounded-full px-7 text-[16px] font-semibold text-navy disabled:cursor-default">
        {adding ? copy.explore.adding : copy.explore.add}
      </button>
      {why && <p role="alert" className="mt-3 text-[15px] text-byrne-red-ink">{why}</p>}
    </div>
  );
}
