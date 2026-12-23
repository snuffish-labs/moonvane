// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlanView } from "../../../src/main/plans/plans.js";
import { PlanPane } from "../../../src/renderer/chat/PlanPane.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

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
  handoffs: [],
  error: null,
};

const rows = () => within(screen.getByRole("list")).getAllByRole("listitem");

describe("the Plan pane", () => {
  it("lists the phases: this session's with its tokens, then Next and Not started", () => {
    render(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={plan}
        tokens={612_400}
        onScreens={vi.fn()}
        onReview={vi.fn()}
        onOpenHandoff={vi.fn()}
      />,
    );
    expect(screen.getByRole("region", { name: "Plan pane" }).querySelector("header")?.textContent).toBe(
      "PlanCheckout rewrite · 5 phasesScreensReviewMaximize",
    );
    expect(screen.getByText(/^Read from the headings and checkboxes in/).textContent).toContain("docs/plan.md");
    expect(rows().map((r) => r.textContent)).toEqual([
      "1Map the cartDone",
      "Done: 2Payment serviceSession 2 · 612k tokensHandoff not written yet",
      "3Checkout UINext",
      "4ReceiptsNot started",
      "5Clean upNot started",
    ]);
    expect(rows().map((r) => r.getAttribute("aria-current"))).toEqual([null, "step", null, null, null]);
  });

  it.each([
    ["a wide window", 1200, false, 640, 920],
    ["a narrow one", 800, false, 440, 520],
    ["a workspace split in panes", 1200, true, 640, 660],
  ])(
    "takes its usual width in %s, and its divider moves it while the chats keep their room",
    (_window, room, split, usual, widest) => {
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(room);
      const pane = (maximized: boolean) => (
        <PlanPane
          split={split}
          starting={false}
          maximized={maximized}
          onMaximize={vi.fn()}
          plan={plan}
          tokens={null}
          onScreens={vi.fn()}
          onReview={vi.fn()}
          onOpenHandoff={vi.fn()}
        />
      );
      const { rerender } = render(pane(false));
      const width = () => screen.getByRole("region", { name: "Plan pane" }).style.getPropertyValue("--plan-width");
      expect(Number.parseFloat(width())).toBeCloseTo(usual);
      const divider = screen.getByRole("separator", { name: /Resize plan/ });
      divider.setPointerCapture = vi.fn();
      fireEvent.pointerDown(divider, { clientX: 500 });
      fireEvent.pointerMove(divider, { clientX: -500 });
      expect(Number.parseFloat(width())).toBeCloseTo(widest);
      fireEvent.pointerMove(divider, { clientX: 1500 });
      fireEvent.pointerUp(divider, { clientX: 1500 });
      expect(width()).toBe("420px");
      expect(localStorage.getItem("moonvane.size.plan")).toBe("420");
      rerender(pane(true));
      expect(screen.queryByRole("separator")).toBeNull();
    },
  );

  it("follows the plan as it changes", () => {
    const { rerender } = render(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={plan}
        tokens={null}
        onScreens={vi.fn()}
        onReview={vi.fn()}
        onOpenHandoff={vi.fn()}
      />,
    );
    const edited = { ...plan, phases: plan.phases.map((p) => (p.number === 3 ? { ...p, done: true } : p)) };
    rerender(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={edited}
        tokens={null}
        onScreens={vi.fn()}
        onReview={vi.fn()}
        onOpenHandoff={vi.fn()}
      />,
    );
    expect(rows().map((r) => r.textContent?.replace(/^.*?\d/, ""))).toEqual([
      "Map the cartDone",
      "Payment serviceSession 2Handoff not written yet",
      "Checkout UIDone",
      "ReceiptsNext",
      "Clean upNot started",
    ]);
  });

  it("shows the tokens and the handoff of a phase that wrote one, and opens it", () => {
    const file = "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/1-to-2.md";
    const onOpenHandoff = vi.fn();
    const handedOff = {
      ...plan,
      handoffs: [
        { number: 1, file, tokens: 318_000 },
        { number: 2, file: "2-to-3.md", tokens: null },
      ],
    };
    render(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={handedOff}
        tokens={612_400}
        onScreens={vi.fn()}
        onReview={vi.fn()}
        onOpenHandoff={onOpenHandoff}
      />,
    );
    expect(
      rows()
        .map((r) => r.textContent)
        .slice(0, 2),
    ).toEqual([
      "1Map the cartSession 1 · 318k tokensHandoff 1 → 2",
      "Done: 2Payment serviceSession 2 · 612k tokensHandoff 2 → 3",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Handoff 1 → 2" }));
    expect(onOpenHandoff).toHaveBeenCalledWith(file);
  });

  it("goes back to the screens and to Review from its header", () => {
    const onScreens = vi.fn();
    const onReview = vi.fn();
    render(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={plan}
        tokens={null}
        onScreens={onScreens}
        onReview={onReview}
        onOpenHandoff={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Screens" }));
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect([onScreens.mock.calls.length, onReview.mock.calls.length]).toEqual([1, 1]);
  });
});

describe("a phase's menu", () => {
  const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
  const file = "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/1-to-2.md";
  const handedOff = { ...plan, handoffs: [{ number: 1, file, tokens: 318_000 }] };

  it("opens the handoff as its link does, outlining the row and picking nothing", () => {
    const onOpenHandoff = vi.fn();
    render(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={handedOff}
        tokens={null}
        onScreens={vi.fn()}
        onReview={vi.fn()}
        onOpenHandoff={onOpenHandoff}
      />,
    );
    const row = rows()[0]?.firstElementChild as Element;
    rightClick(row);
    expect(screen.getByRole("menu", { name: "Handoff 1 → 2" })).toBeTruthy();
    expect(row.hasAttribute("data-open")).toBe(true);
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Open handoff"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Open handoff" }));
    expect(onOpenHandoff).toHaveBeenCalledExactlyOnceWith(file);
  });

  it("is only on a phase with a handoff", () => {
    render(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={handedOff}
        tokens={null}
        onScreens={vi.fn()}
        onReview={vi.fn()}
        onOpenHandoff={vi.fn()}
      />,
    );
    rightClick(rows()[2]?.firstElementChild as Element);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
