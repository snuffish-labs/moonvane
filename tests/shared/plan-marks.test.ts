import { describe, expect, it } from "vitest";
import { planMarks } from "../../src/shared/plan-marks.js";

const cart = { name: "Map the cart", steps: ["List what reads the cart", "Write its states down"] };
const payment = { name: "Payment service", steps: ["Move the charge", "Retry a failed charge", "Test a timeout"] };
const page = { name: "One-page checkout", steps: ["Put payment on one page"] };
const before = [cart, payment, page];

describe("planMarks", () => {
  it("marks a phase split in two as the board does: the first Changed, the second New, the rest as they were", () => {
    const first = { name: "Move the card charge", steps: ["Move the charge", "Keep the old checkout working"] };
    const second = { name: "Retry failed charges", steps: ["Retry a failed charge", "Test a timeout"] };
    expect(planMarks(before, [cart, first, second, page])).toEqual([null, "Changed", "New", null]);
  });

  it("marks nothing when phases only change places, or one is removed", () => {
    expect(planMarks(before, [page, cart, payment])).toEqual([null, null, null]);
    expect(planMarks(before, [cart, page])).toEqual([null, null]);
  });

  it("marks a renamed phase with the same steps Changed, not New, wherever it stands", () => {
    expect(planMarks(before, [{ ...payment, name: "Payments" }, cart, page])).toEqual(["Changed", null, null]);
  });

  it("marks a phase Changed when a step is added, reworded, dropped or moved within it", () => {
    const { steps } = payment;
    for (const now of [[...steps, "Keep a log"], ["Move the card charge", ...steps.slice(1)], [], steps.toReversed()])
      expect(planMarks([cart, payment], [cart, { ...payment, steps: now }])).toEqual([null, "Changed"]);
  });

  it("marks a phase that shares nothing New, and a second copy of one too", () => {
    const flag = { name: "Turn it on", steps: ["Put it behind a flag"] };
    expect(planMarks(before, [...before, flag])).toEqual([null, null, null, "New"]);
    expect(planMarks(before, [...before, cart])).toEqual([null, null, null, "New"]);
  });

  it("doesn't count the blank steps and spaces the user left, which Claude never saw", () => {
    const typed = { name: "Map the cart ", steps: [...cart.steps, ""] };
    expect(planMarks([typed], [cart])).toEqual([null]);
  });
});
