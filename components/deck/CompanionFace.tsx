// PLACEHOLDER: a little sprout, until the companion's real look has been designed. To replace it, keep the three moods.
// idle has no motion at all, so it stays out of the way.
export type Mood = "idle" | "working" | "speaking";

export function CompanionFace({ mood, size = 40 }: { mood: Mood; size?: number }) {
  const up = mood === "working" ? -2.2 : 0;
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden className={`companion companion-${mood} shrink-0`}>
      <g className="companion-leaves" fill="var(--color-branch)">
        <path d="M19.6 14.5C19.8 7.6 14.4 3.4 7.6 4c-.2 6.6 4.6 10.8 12 10.5Z" />
        <path d="M20.2 14.5c-.4-5.4 3.4-9 9.6-9 .6 5.6-3.2 9.2-9.6 9Z" opacity={0.75} />
      </g>
      <path d="M20 13.5c8.6 0 14 4.8 14 11.8S28.6 37 20 37 6 32.3 6 25.3s5.4-11.8 14-11.8Z" fill="var(--color-chalk)" />
      <g stroke="var(--color-board)" strokeWidth={2} strokeLinecap="round" fill="none">
        {mood === "speaking"
          ? <path d="M12.8 24.6c.7-1.7 3.2-1.7 3.9 0M23.3 24.6c.7-1.7 3.2-1.7 3.9 0" />
          : <path d={`M14.8 ${24 + up}v.01M25.2 ${24 + up}v.01`} strokeWidth={3.6} />}
        {mood === "speaking"
          ? <path d="M17 28.6c.5 3.2 5.5 3.2 6 0Z" fill="var(--color-board)" strokeLinejoin="round" strokeWidth={1.4} />
          : <path d={mood === "working" ? "M18.5 29.5h3" : "M17.4 29c1.3 1.3 3.9 1.3 5.2 0"} strokeWidth={1.8} />}
      </g>
    </svg>
  );
}
