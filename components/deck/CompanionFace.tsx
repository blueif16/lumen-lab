// PLACEHOLDER: a plain face, until we design the companion. To replace it, keep the three moods.
// idle has no motion at all, so it stays out of the way.
export type Mood = "idle" | "working" | "speaking";

export function CompanionFace({ mood, size = 32 }: { mood: Mood; size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden className="shrink-0">
      <circle cx="16" cy="16" r="16" fill="var(--color-companion)" />
      <path d={mood === "working" ? "M11 16h.01M16 16h.01M21 16h.01" : "M11.5 13.5v5M20.5 13.5v5"} stroke="var(--color-ink)" strokeWidth={3.4} strokeLinecap="round"
        className={mood === "working" ? "motion-safe:animate-pulse" : undefined} />
    </svg>
  );
}
