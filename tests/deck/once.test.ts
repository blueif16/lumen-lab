// A double click on a button that goes away with its first half (components/deck/once.ts).
import { expect, it } from "vitest";
import { onlyOnce } from "../../components/deck/once";

const press = (page: EventTarget, type: string, detail: number) => {
  const e = Object.assign(new Event(type, { cancelable: true }), { detail });
  return page.dispatchEvent(e); // false: it was kept from doing anything
};

it("keeps the second half of the double click from what lies there, and nothing after it", () => {
  const page = new EventTarget();
  onlyOnce(page);
  expect([press(page, "mousedown", 2), press(page, "click", 2)]).toEqual([false, false]);
  expect([press(page, "mousedown", 2), press(page, "click", 2)]).toEqual([true, true]);
});

it("leaves the next click alone when it was pressed once", () => {
  const page = new EventTarget();
  onlyOnce(page);
  expect([press(page, "mousedown", 1), press(page, "click", 1), press(page, "click", 2)]).toEqual([true, true, true]);
});
