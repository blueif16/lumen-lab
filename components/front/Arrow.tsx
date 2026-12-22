/** The arrow on the buttons that go to the page beside this one, to the right or back to the left. */
export const Arrow = ({ back = false, size = 20 }: { back?: boolean; size?: number }) => (
  <svg aria-hidden viewBox="0 0 20 20" width={size} height={size} style={back ? { scale: "-1 1" } : undefined}>
    <path d="M4 10h11.5M10.5 4.5 16 10l-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
