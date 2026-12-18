"use client";
// Plans a course map on a topic and opens its page; one a day, so it says when the next one can be planned.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { copy } from "@/lib/copy";
import { whenText } from "@/lib/when";
import { planMap } from "./api";
import { Star } from "./Marks";

export function PlanButton({ topic, className }: { topic: string; className?: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ s: "idle" | "working" | "failed" } | { s: "later"; opensAt: number }>({ s: "idle" });
  const go = async () => {
    if (state.s === "working") return;
    setState({ s: "working" });
    try {
      const r = await planMap(topic);
      if (r.ok) router.push(`/courses/${r.body.courseId}`);
      else setState(r.opensAt ? { s: "later", opensAt: r.opensAt } : { s: "failed" });
    } catch {
      setState({ s: "failed" });
    }
  };
  return (
    <div className={className}>
      <button type="button" onClick={go} disabled={state.s === "working"}
        className="leaf inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-full px-6 text-[16px] font-semibold text-navy disabled:cursor-default">
        <Star size={15} className={state.s === "working" ? "animate-spin [animation-duration:2s]" : undefined} />
        {state.s === "working" ? copy.search.making : copy.search.make(topic)}
      </button>
      {state.s === "failed" && <p role="alert" className="mt-3 text-[15px] text-byrne-red-ink">{copy.search.failed}</p>}
      {state.s === "later" && <p role="alert" className="mt-3 text-[15px] text-byrne-blue">{copy.search.notToday(whenText(state.opensAt))}</p>}
    </div>
  );
}
