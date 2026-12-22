/** A small slide in the middle of a title, which he underlines again and again. One on a page, no more (docs/design/front.md). */
export const SlideIcon = () => (
  <svg aria-hidden viewBox="0 0 64 52" className="r-icon">
    <rect x="2" y="2" width="60" height="48" rx="13" fill="var(--color-slide)" />
    <rect x="13" y="14" width="26" height="6.5" rx="3.25" fill="var(--color-navy)" />
    <rect x="13" y="26" width="38" height="5" rx="2.5" fill="var(--color-paper)" />
    <path d="M15.5 38.5h33" pathLength="1" className="r-icon-line" />
  </svg>
);
