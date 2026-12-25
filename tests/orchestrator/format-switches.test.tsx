import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormatSwitches } from "../../components/deck/FormatSwitches";
import { FORMAT_NAMES, nearestOn } from "../../lib/interactions";
import { FORMATS, prefsSchema, type Format, type Prefs } from "../../lib/types";

const value: Prefs = { teaching: true, off: ["gap"], look: { shape: "arrow", color: "sand" } };

/** Every switch the component returns, by name. */
function switches(node: ReactNode, found: Record<string, { on: boolean; onFlip?: () => void }> = {}) {
  for (const child of [node].flat(Infinity)) {
    const props = (child as ReactElement<{ name?: string; on?: boolean; onFlip?: () => void; children?: ReactNode }> | null)?.props;
    if (props?.on !== undefined) found[props.name!] = { on: props.on, onFlip: props.onFlip };
    if (props?.children) switches(props.children, found);
  }
  return found;
}
function flip(name: string, from = value) {
  let next: Prefs | undefined;
  switches(FormatSwitches({ value: from, onChange: (p) => { next = p; } }))[name].onFlip?.();
  return next;
}

describe("FormatSwitches", () => {
  it("has a switch for teaching and one for each format, in the state they're in", () => {
    const all = switches(FormatSwitches({ value, onChange: () => {} }));
    expect(Object.keys(all)).toEqual(["Teach me on each slide", ...["answer", "points", "comparison", "drawing", "worked_example", "board", "question", "pop_quiz", "order", "sort", "match", "gap", "label", "spot", "guess"].map((f) => FORMAT_NAMES[f as Format])]);
    expect(Object.values(all).filter((s) => !s.on)).toHaveLength(1);
    const html = renderToStaticMarkup(<FormatSwitches value={value} onChange={() => {}} />);
    expect(html.match(/role="switch"/g)).toHaveLength(FORMATS.length); // "show" has none, and the teaching has one
    expect(html.match(/aria-checked="false"/g)).toHaveLength(1);
  });

  it("changes one thing at a time and passes the rest on, also the companion's look", () => {
    expect(flip(FORMAT_NAMES.gap)).toEqual({ ...value, off: [] });
    expect(flip(FORMAT_NAMES.drawing)).toEqual({ ...value, off: ["gap", "drawing"] });
    expect(flip("Teach me on each slide")).toEqual({ ...value, teaching: false });
    expect(flip(FORMAT_NAMES.answer)).toBeUndefined();
    const all = FORMATS.filter((f) => f !== "answer" && f !== "show").reduce<Prefs>((p, f) => flip(FORMAT_NAMES[f], p)!, { teaching: true, off: [] });
    expect(prefsSchema.safeParse(all).success).toBe(true);
  });
});

describe("the nearest format that's on", () => {
  const on = (...off: Format[]) => (f: Format) => !off.includes(f);
  it("stays in its group, and is a written answer when nothing in it is on", () => {
    for (const f of FORMATS) expect(nearestOn(f, on())).toBe(f);
    expect(nearestOn("label", on("label", "gap", "spot"))).toBe("match");
    expect(nearestOn("show", on("show"))).toBe("drawing");
    expect(nearestOn("question", on("question", "pop_quiz"))).toBe("answer");
    expect(nearestOn("comparison", on("comparison", "points"))).toBe("answer");
  });
});
