// Labels alternate letters and numbers by depth: 4 → 4.a → 4.a.1 → 4.a.1.a
const letters = (n: number): string =>
  n <= 26 ? String.fromCharCode(96 + n) : letters(Math.floor((n - 1) / 26)) + letters(((n - 1) % 26) + 1);

/** `order` is the child's 1-based position among its siblings. */
export function childLabel(parentLabel: string, order: number): string {
  const depth = parentLabel.split(".").length;
  return `${parentLabel}.${depth % 2 === 1 ? letters(order) : order}`;
}
