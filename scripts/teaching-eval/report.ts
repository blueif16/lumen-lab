// What a run says, in sentences: how many talks out of how many, and why not in the others.
import { CASES } from "./cases";
import { count, ENOUGH, isTrusted, markNames, MARKS, type Agreement, type Mark, type Marks, type PersonMarks } from "./marks";
import type { Talk } from "./talk";

export interface Run { run: string; standIn: boolean; wishes: string; talks: Talk[] }
export interface Judged { version: string; marks: Record<string, Marks>; /** For each talk: did the judge notice the wrong sentence that was put in? */ planted: Record<string, boolean> }

export const STAND_IN_NOTE = "THIS RUN TALKED TO THE STAND-IN. Every word in it comes from a script, so it shows that the parts work together and says nothing at all about how he teaches.";
const of = (n: number, all: number) => `${n} of ${all}`;
const mean = (a: number[]) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
const list = (ids: string[]) => ids.join(", ");

/** `agreed`: over every run a person has marked, with this same judge. `person`: their marks for this run, when they're in. */
export function report({ run, standIn, wishes, talks }: Run, judged: Judged | null, agreed: Record<Mark, Agreement> | null, person: PersonMarks | null): string {
  const out: string[] = [];
  if (standIn) out.push(STAND_IN_NOTE, "");
  const ok = talks.filter((t) => !t.error);
  out.push(`Run "${run}": ${of(ok.length, talks.length)} talks went through.${wishes ? ` What the student wished: "${wishes}"` : ""}`);
  for (const t of talks) if (t.error) out.push(`  ${t.id} broke off: ${t.error}`);
  if (!ok.length) return out.join("\n");

  const counted = ok.map((t) => ({ id: t.id, ...count(t, CASES.find((c) => c.id === t.id)!.test) }));
  const held = counted.filter((c) => c.heldBefore), learned = held.filter((c) => c.rightAfter), not = held.filter((c) => !c.rightAfter);
  out.push("", "Counted, without a judge");
  out.push(`  On paper, ${of(held.length, ok.length)} students ticked their wrong idea before the talk. ${held.length ? `After it, ${of(learned.length, held.length)} of them ticked the right answer.` : ""}`);
  if (not.length) out.push(`    Still wrong: ${list(not.map((c) => c.id))}`);
  if (held.length < ok.length) out.push(`    Never had it wrong, so these talks say nothing here: ${list(counted.filter((c) => !c.heldBefore).map((c) => c.id))}`);
  const turns = counted.reduce((n, c) => n + c.turns, 0), back = counted.reduce((n, c) => n + c.asksBack, 0), most = counted.reduce((a, b) => (b.inARow > a.inARow ? b : a));
  out.push(`  He says ${mean(counted.map((c) => c.wordsATurn))} words in a turn on average, and in ${of(back, turns)} turns he asks something back.${most.inARow > 2 ? ` In ${most.id} he asked ${most.inARow} turns in a row, which wears people out.` : ""}`);
  out.push(`  All of an answer was there after ${(mean(ok.flatMap((t) => t.answerMs)) / 1000).toFixed(1)} s on average.`);
  if (!judged) return out.join("\n");

  out.push("", "What a judge read in the talks");
  const noticed = Object.values(judged.planted);
  if (noticed.length) out.push(`  A test of the judge first: a wrong sentence was put into a copy of each talk, and it noticed ${of(noticed.filter(Boolean).length, noticed.length)}.${noticed.every(Boolean) ? "" : ` Missed in: ${list(Object.keys(judged.planted).filter((id) => !judged.planted[id]))}`}`);
  if (!agreed || !markNames.some((m) => agreed[m].of)) {
    out.push("  Its marks are closed until a person has marked the same talks. Open form.html, tick what you find, save, and run this again with --person <the saved file>.");
    return out.join("\n");
  }
  for (const m of markNames) {
    const a = agreed[m], { name, good } = MARKS[m];
    const theirs = person && Object.entries(judged.marks).filter(([id]) => typeof person[id]?.[m] === "boolean");
    if (!theirs?.length && !isTrusted(a)) {
      out.push(`  ${name}: not counted. ${a.of < ENOUGH ? `Only ${a.of} talks have been marked by a person so far, and it takes ${ENOUGH}.` : `The judge and a person said the same in only ${of(a.same, a.of)} talks.`}`);
      continue;
    }
    // A person's own word goes first. The judge's stands in where they agreed often enough.
    const rows = theirs?.length ? theirs.map(([id, marks]) => ({ id, yes: person![id]![m]!, why: marks[m].yes === person![id]![m] ? marks[m].why : "" })) : Object.entries(judged.marks).map(([id, marks]) => ({ id, yes: marks[m].yes, why: marks[m].why }));
    const yes = rows.filter((r) => r.yes);
    out.push(`  ${name}: ${of(yes.length, rows.length)} talks${theirs?.length ? " (your marks)" : ""}`);
    for (const r of good ? rows.filter((x) => !x.yes) : yes) out.push(`    ${good ? "not in " : ""}${r.id}${r.why ? `: ${r.why}` : ""}`);
  }
  out.push("", "Does the judge see what a person sees?");
  for (const m of markNames) {
    const a = agreed[m];
    if (!a.of) continue;
    out.push(`  ${MARKS[m].name}: the same in ${of(a.same, a.of)} talks${isTrusted(a) ? ", so its word counts" : a.of < ENOUGH ? `, too few to say (it takes ${ENOUGH})` : ", so its word isn't used"}.`);
    for (const x of a.apart) out.push(`    ${x.id}: you said ${x.person ? "yes" : "no"}, it said ${x.judge.yes ? "yes" : "no"}${x.judge.why ? `, because: ${x.judge.why}` : ""}`);
  }
  return out.join("\n");
}
