// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlanStrip } from "../../../src/renderer/chat/PlanStrip.js";

afterEach(cleanup);

const NO_PULL = { pull: null, onOpenPull: () => undefined };

describe("PlanStrip", () => {
  it("shows the session's context in thousands and percent, with a tick where it compacts", () => {
    render(
      <PlanStrip
        {...NO_PULL}
        starting={false}
        warnAt={null}
        plan={null}
        pane
        onPane={vi.fn()}
        context={{ tokens: 612_400, max: 1_000_000, percent: 61.2, autoCompact: 800_000 }}
      />,
    );
    expect(screen.getByRole("region", { name: "Plan" }).textContent).toBe("Context612k · 61%");
    const meter = screen.getByRole("meter", { name: "Context used" });
    expect(meter.getAttribute("aria-valuenow")).toBe("61");
    expect(meter.getAttribute("aria-valuetext")).toBe("612k tokens, 61%; Claude Code compacts at 80%");
    expect(meter.getAttribute("title")).toBe("Claude Code compacts at 80%");
    expect(meter.querySelector<HTMLElement>(".kd-context-tick")?.style.left).toBe("80%");
  });

  it("turns the meter peach in a plan session at Settings' Suggest a handoff at, not below it", () => {
    const strip = (percent: number) =>
      render(
        <PlanStrip
          {...NO_PULL}
          starting={false}
          warnAt={60}
          plan={null}
          pane
          onPane={vi.fn()}
          context={{ tokens: percent * 10_000, max: 1_000_000, percent, autoCompact: null }}
        />,
      );
    strip(59.4);
    expect(screen.getByRole("meter", { name: "Context used" }).hasAttribute("data-past")).toBe(false);
    cleanup();
    strip(60);
    const meter = screen.getByRole("meter", { name: "Context used" });
    expect(meter.hasAttribute("data-past")).toBe(true);
    expect(meter.getAttribute("aria-valuetext")).toBe("600k tokens, 60%; past 60%, a good time to hand off");
  });

  it("has no tick when Claude Code won't compact on its own", () => {
    render(
      <PlanStrip
        {...NO_PULL}
        starting={false}
        warnAt={null}
        plan={null}
        pane
        onPane={vi.fn()}
        context={{ tokens: 41_000, max: 200_000, percent: 20.5, autoCompact: null }}
      />,
    );
    expect(screen.getByRole("region", { name: "Plan" }).textContent).toBe("Context41k · 21%");
    const meter = screen.getByRole("meter", { name: "Context used" });
    expect(meter.getAttribute("aria-valuetext")).toBe("41k tokens, 21%");
    expect(meter.querySelector(".kd-context-tick")).toBeNull();
  });

  it("shows no meter before the session has read its context", () => {
    render(<PlanStrip {...NO_PULL} starting={false} warnAt={null} plan={null} context={null} pane onPane={vi.fn()} />);
    expect(screen.getByRole("region", { name: "Plan" })).toBeTruthy();
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("says where the session is in its plan, with a ring per phase and this session's marked", () => {
    const plan = {
      file: "docs/plan.md",
      path: "/Users/me/work/shop-web/docs/plan.md",
      title: "Checkout rewrite",
      phases: [
        { number: 1, name: "Map the cart", done: true },
        { number: 2, name: "Payment service", done: false },
        { number: 3, name: "Checkout UI", done: false },
      ],
      current: 2,
      handoffs: [],
      error: null,
    };
    const { container } = render(
      <PlanStrip {...NO_PULL} starting={false} warnAt={null} plan={plan} context={null} pane onPane={vi.fn()} />,
    );
    const button = screen.getByRole("button", { name: "Checkout rewrite Phase 2/3 · Payment service" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    const rings = [...container.querySelectorAll(".kd-plan-ring")];
    expect(rings.map((r) => r.querySelector("svg")?.getAttribute("data-state"))).toEqual(["done", "idle", "idle"]);
    expect(rings.map((r) => r.hasAttribute("data-current"))).toEqual([false, true, false]);
  });

  it("has no rings for a plan too long for them, and still says which phase it is on", () => {
    const phases = Array.from({ length: 13 }, (_, i) => ({ number: i + 1, name: `Part ${i + 1}`, done: i < 11 }));
    const plan = { file: "plan.md", path: "/plan.md", title: "Long", phases, current: 12, handoffs: [], error: null };
    const { container } = render(
      <PlanStrip {...NO_PULL} starting={false} warnAt={null} plan={plan} context={null} pane onPane={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Long Phase 12/13 · Part 12" })).toBeTruthy();
    expect(container.querySelector(".kd-ring")).toBeNull();
  });

  it("says why the plan file can't be read, keeping what it read last", () => {
    const plan = {
      file: "plan.md",
      path: "/Users/me/work/shop-web/plan.md",
      title: null,
      phases: [{ number: 1, name: "Map the cart", done: false }],
      current: 1,
      handoffs: [],
      error: "The plan has no phases: no heading has checkboxes under it",
    };
    render(<PlanStrip {...NO_PULL} starting={false} warnAt={null} plan={plan} context={null} pane onPane={vi.fn()} />);
    expect(screen.getByText(/^Can't read the plan: The plan has no phases/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "plan.md Phase 1/1 · Map the cart" })).toBeTruthy();
  });

  it("shows or hides the Plan pane from the plan's button", () => {
    const onPane = vi.fn();
    const plan = {
      file: "docs/plan.md",
      path: "/Users/me/work/shop-web/docs/plan.md",
      title: null,
      phases: [],
      current: 1,
      handoffs: [],
      error: null,
    };
    render(
      <PlanStrip {...NO_PULL} starting={false} warnAt={null} plan={plan} context={null} pane={false} onPane={onPane} />,
    );
    const button = screen.getByRole("button", { name: "docs/plan.md Phase 1" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(onPane).toHaveBeenCalledTimes(1);
  });

  it("shows a calm badge when the phase handoff is held for a queued user message", () => {
    const plan = {
      file: "docs/plan.md",
      path: "/shop-web/docs/plan.md",
      title: "Checkout rewrite",
      phases: [
        { number: 1, name: "Payment API", done: true },
        { number: 2, name: "Checkout screens", done: true },
      ],
      current: 2,
      handoffs: [],
      error: null,
      holdingHandoff: "queued" as const,
    };
    render(
      <PlanStrip
        {...NO_PULL}
        starting={false}
        warnAt={null}
        plan={plan}
        context={null}
        pane={false}
        onPane={vi.fn()}
      />,
    );
    expect(screen.getByText("Handoff waits for queued message")).toBeTruthy();
  });

  it("shows Paused before compact when the session is paused in PreCompact (PL12)", () => {
    const plan = {
      file: "docs/plan.md",
      path: "/shop-web/docs/plan.md",
      title: "Checkout rewrite",
      phases: [
        { number: 1, name: "Payment API", done: true },
        { number: 2, name: "Checkout screens", done: false },
      ],
      current: 2,
      handoffs: [],
      error: null,
    };
    render(
      <PlanStrip
        {...NO_PULL}
        starting={false}
        warnAt={null}
        plan={plan}
        context={null}
        pane={false}
        onPane={vi.fn()}
        pausedCompact
      />,
    );
    expect(screen.getByRole("status").textContent).toBe("Paused before compact");
  });

  const pull = {
    ...{ organization: "shop", project: "payments", repository: "billing", title: "Fix rounding", description: "" },
    ...{ source: "fix/rounding", target: "main", commits: 2 },
  };

  it("names a pushed branch without a pull request beside Open PR, and only the branch in a plan", () => {
    const onOpenPull = vi.fn();
    const plan = {
      ...{ file: "docs/plan.md", path: "/shop-web/docs/plan.md", title: "Checkout rewrite", current: 1 },
      phases: [{ number: 1, name: "Payment API", done: false }],
      ...{ handoffs: [], error: null },
    };
    const strip = (commits: number, inPlan: boolean) => (
      <PlanStrip
        {...{ starting: false, warnAt: null, context: null, pane: false, onPane: vi.fn(), onOpenPull }}
        plan={inPlan ? plan : null}
        pull={{ ...pull, commits }}
      />
    );
    const { rerender } = render(strip(2, false));
    const words = () => screen.getByText("fix/rounding").parentElement;
    expect(words()?.textContent).toBe("fix/rounding into main · 2 commits pushed");
    fireEvent.click(screen.getByRole("button", { name: "Open PR" }));
    expect(onOpenPull).toHaveBeenCalledOnce();
    rerender(strip(1, true));
    expect(words()?.textContent).toBe("fix/rounding");
    expect(words()?.title).toBe("fix/rounding into main · 1 commit pushed");
    expect(screen.getByRole("button", { name: "Open PR" })).toBeTruthy();
  });
});
