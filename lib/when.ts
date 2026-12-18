// "tomorrow at 9:14": when something opens, in the visitor's own clock and words.
import { copy } from "./copy";

export function whenText(at: number, now = Date.now(), locale?: string): string {
  if (at <= now) return copy.when.now;
  const d = new Date(at), n = new Date(now);
  const time = d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()) / 86_400_000);
  if (days === 0) return copy.when.today(time);
  if (days === 1) return copy.when.tomorrow(time);
  return copy.when.day(d.toLocaleDateString(locale, days < 7 ? { weekday: "long" } : { weekday: "long", month: "long", day: "numeric" }), time);
}
