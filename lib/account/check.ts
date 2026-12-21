// The mark on the guests our own checks make, so they can be counted apart from real people (scripts/guests.ts).
//
// Every browser of scripts/check-deployed.ts and of the drives under tests/ sends `x-lumen-check: <run label>` on the request
// that makes its guest (tests/remote.ts, letIn), and the guest keeps the label in users.check_run; null is a real person.
// It is only a label: nothing decides anything by it, and the pages never see it. With no request (a Workflow step, a
// script, a test) there is no header, and so no label.

export const CHECK_HEADER = "x-lumen-check";
/** A run label is a script's name and its start time; anything longer is cut here. */
export const CHECK_LABEL_MAX = 100;

/** The label as it is kept: printable ASCII only, trimmed and cut to CHECK_LABEL_MAX. null when nothing is left. */
export function checkLabel(value: string | null | undefined): string | null {
  const label = (value ?? "").replace(/[^\x20-\x7e]/g, "").trim().slice(0, CHECK_LABEL_MAX).trim();
  return label || null;
}

/** The check run the request being handled comes from, or null: a real person, or no request at all. */
export async function checkRunOfRequest(): Promise<string | null> {
  try {
    const { headers } = await import("next/headers");
    return checkLabel((await headers()).get(CHECK_HEADER));
  } catch {
    // Outside a request (a Workflow step, a script, a test), headers() throws.
    return null;
  }
}
