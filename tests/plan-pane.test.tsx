// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlanView } from "../src/plans.js";
import { PlanPane } from "../src/renderer/chat/PlanPane.js";

afterEach(cleanup);

const plan: PlanView = {
  file: "docs/plan.md",
  path: "/Users/me/work/shop-web/docs/plan.md",
  title: "Checkout rewrite",
  phases: ["Map the cart", "Payment service", "Checkout UI", "Receipts", "Clean up"].map((name, i) => ({
    number: i + 1,
    name,
    done: i < 2,
  })),
  current: 2,
  error: null,
};

const rows = () => within(screen.getByRole("list")).getAllByRole("listitem");

describe("the Plan pane", () => {
  it("lists the phases: this session's with its tokens, then Next and Not started", () => {
    render(<PlanPane plan={plan} tokens={612_400} onScreens={vi.fn()} onReview={vi.fn()} />);
    expect(screen.getByRole("region", { name: "Plan pane" }).querySelector("header")?.textContent).toBe(
      "PlanCheckout rewrite · 5 phasesScreensReview",
    );
    expect(screen.getByText(/^Read from the headings and checkboxes in/).textContent).toContain("docs/plan.md");
    expect(rows().map((r) => r.textContent)).toEqual([
      "1Map the cartDone",
      "Done: 2Payment serviceSession 2 · 612k tokens",
      "3Checkout UINext",
      "4ReceiptsNot started",
      "5Clean upNot started",
    ]);
    expect(rows().map((r) => r.getAttribute("aria-current"))).toEqual([null, "step", null, null, null]);
  });

  it("follows the plan as it changes", () => {
    const { rerender } = render(<PlanPane plan={plan} tokens={null} onScreens={vi.fn()} onReview={vi.fn()} />);
    const edited = { ...plan, phases: plan.phases.map((p) => (p.number === 3 ? { ...p, done: true } : p)) };
    rerender(<PlanPane plan={edited} tokens={null} onScreens={vi.fn()} onReview={vi.fn()} />);
    expect(rows().map((r) => r.textContent?.replace(/^.*?\d/, ""))).toEqual([
      "Map the cartDone",
      "Payment serviceSession 2",
      "Checkout UIDone",
      "ReceiptsNext",
      "Clean upNot started",
    ]);
  });

  it("goes back to the screens and to Review from its header", () => {
    const onScreens = vi.fn();
    const onReview = vi.fn();
    render(<PlanPane plan={plan} tokens={null} onScreens={onScreens} onReview={onReview} />);
    fireEvent.click(screen.getByRole("button", { name: "Screens" }));
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect([onScreens.mock.calls.length, onReview.mock.calls.length]).toEqual([1, 1]);
  });
});
