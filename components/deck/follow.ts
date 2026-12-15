const NEAR = 40;

/**
 * Keeps a scrolling box at its newest words, until the student scrolls up to read. Back at the end, it follows again.
 * Only a move upwards counts: a scroll event can come after still more words have been added, and then being far from
 * the end says nothing about the student.
 */
export function followEnd(el: HTMLElement): () => void {
  let following = true;
  let last = el.scrollTop;
  const onScroll = () => {
    if (el.scrollHeight - el.scrollTop - el.clientHeight < NEAR) following = true;
    else if (el.scrollTop < last) following = false;
    last = el.scrollTop;
  };
  const observer = new ResizeObserver(() => { if (following) el.scrollTop = el.scrollHeight; });
  observer.observe(el);
  observer.observe(el.firstElementChild!);
  el.addEventListener("scroll", onScroll, { passive: true });
  return () => { observer.disconnect(); el.removeEventListener("scroll", onScroll); };
}
