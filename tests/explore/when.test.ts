import { describe, expect, it } from "vitest";
import { whenText } from "../../lib/when";

const at = (d: string) => new Date(d).getTime();

describe("whenText", () => {
  const now = at("2026-12-17T22:00:00");
  it("says now for a time that has come", () => expect(whenText(now - 1, now)).toBe("now"));
  it("says today, tomorrow, or the day", () => {
    expect(whenText(at("2026-12-17T23:30:00"), now, "en-GB")).toBe("today at 23:30");
    expect(whenText(at("2026-12-18T09:14:00"), now, "en-GB")).toBe("tomorrow at 9:14");
    expect(whenText(at("2026-12-20T09:14:00"), now, "en-GB")).toBe("on Sunday at 9:14");
    expect(whenText(at("2027-01-05T09:14:00"), now, "en-GB")).toBe("on Tuesday 5 January at 9:14");
  });
});
