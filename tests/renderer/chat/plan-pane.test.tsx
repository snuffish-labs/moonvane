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
  it("lists the phases: each with how it stands, this session's with its tokens", () => {
    render(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={plan}
        tokens={612_400}
        onHide={vi.fn()}
        onOpenHandoff={vi.fn()}
      />,
    );
    expect(screen.getByRole("region", { name: "Plan pane" }).querySelector("header")?.textContent).toBe(
      "Plan2 of 5 doneHide planMaximizeCtrl⇧S",
    );
    expect(screen.getByRole("button", { name: "MaximizeCtrl⇧S" })).toBeTruthy();
    expect(screen.getByText("docs/plan.md")).toBeTruthy();
    expect(rows().map((r) => r.textContent)).toEqual([
      "1Map the cartDone",
      "2Payment serviceDone · 612k tokens",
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
          onHide={vi.fn()}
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
      expect(screen.getByRole("button", { name: /^Restore/ }).textContent).toBe("RestoreCtrl⇧S");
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
        onHide={vi.fn()}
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
        onHide={vi.fn()}
        onOpenHandoff={vi.fn()}
      />,
    );
    expect(rows().map((r) => r.textContent?.replace(/^.*?\d/, ""))).toEqual([
      "Map the cartDone",
      "Payment serviceDone",
      "Checkout UIDone",
      "ReceiptsNext",
      "Clean upNot started",
    ]);
  });

  it("says Next of the phase left before this one, once the later ones are done", () => {
    const phases = plan.phases.map((p) => ({ ...p, done: p.number > 1 }));
    render(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={{ ...plan, phases }}
        tokens={null}
        onHide={vi.fn()}
        onOpenHandoff={vi.fn()}
      />,
    );
    expect(rows()[0]?.textContent).toBe("1Map the cartNext");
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
        onHide={vi.fn()}
        onOpenHandoff={onOpenHandoff}
      />,
    );
    expect(
      rows()
        .map((r) => r.textContent)
        .slice(0, 2),
    ).toEqual(["1Map the cartDone · 318k tokensHandoff 1 → 2", "2Payment serviceDone · 612k tokensHandoff 2 → 3"]);
    fireEvent.click(screen.getByRole("button", { name: "Handoff 1 → 2" }));
    expect(onOpenHandoff).toHaveBeenCalledWith(file);
  });

  it("says a phase is under way, or handed off, while the plan file doesn't tick it", () => {
    const open = {
      ...plan,
      phases: plan.phases.map((p) => ({ ...p, done: false })),
      handoffs: [{ number: 1, file: "1-to-2.md", tokens: 318_000 }],
    };
    const pane = (shown: PlanView) => (
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={shown}
        tokens={197_000}
        onHide={vi.fn()}
        onOpenHandoff={vi.fn()}
      />
    );
    const { rerender } = render(pane(open));
    expect(
      rows()
        .map((r) => r.textContent)
        .slice(0, 3),
    ).toEqual([
      "1Map the cartHanded off · 318k tokensHandoff 1 → 2",
      "2Payment serviceUnder way · 197k tokens",
      "3Checkout UINext",
    ]);
    // This session's own phase, once it wrote its handoff.
    rerender(pane({ ...open, handoffs: [{ number: 2, file: "2-to-3.md", tokens: 197_000 }] }));
    expect(rows()[1]?.textContent).toBe("2Payment serviceHanded off · 197k tokensHandoff 2 → 3");
    // A mid-phase handoff on the phase the session is still working on stays Under way (PL15).
    rerender(pane({ ...open, handoffs: [{ number: 2, file: "2-to-3.md", tokens: 197_000, midPhase: true }] }));
    expect(rows()[1]?.textContent).toBe("2Payment serviceUnder way · 197k tokensMid-phase handoff");
  });

  it("hides from its header", () => {
    const onHide = vi.fn();
    render(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={plan}
        tokens={null}
        onHide={onHide}
        onOpenHandoff={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hide plan" }));
    expect(onHide).toHaveBeenCalledOnce();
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
        onHide={vi.fn()}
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
        onHide={vi.fn()}
        onOpenHandoff={vi.fn()}
      />,
    );
    rightClick(rows()[2]?.firstElementChild as Element);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("wraps its header and body in Findable both beside the chat and when maximized", () => {
    const { rerender } = render(
      <PlanPane
        split={false}
        starting={false}
        maximized={false}
        onMaximize={vi.fn()}
        plan={handedOff}
        tokens={null}
        onHide={vi.fn()}
        onOpenHandoff={vi.fn()}
      />,
    );
    expect(document.querySelector(".kd-plan-pane > .kd-findable > .kd-plan-pane-body")).not.toBeNull();
    rerender(
      <PlanPane
        split={false}
        starting={false}
        maximized={true}
        onMaximize={vi.fn()}
        plan={handedOff}
        tokens={null}
        onHide={vi.fn()}
        onOpenHandoff={vi.fn()}
      />,
    );
    expect(document.querySelector(".kd-plan-pane[data-maximized] > .kd-findable > .kd-plan-pane-body")).not.toBeNull();
  });
});
