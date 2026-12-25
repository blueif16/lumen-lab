// Whether what somebody pasted is a link. It needs nothing else, so the import box can ask in the browser.

/** "example.org/notes" → its address, or null when it isn't one. */
export function linkIn(text: string): URL | null {
  const t = text.trim();
  if (/\s/.test(t) || t.length > 2_000) return null;
  const url = URL.canParse(t) ? new URL(t) : /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(t) && URL.canParse(`https://${t}`) ? new URL(`https://${t}`) : null;
  return url && /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url : null;
}
