// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import type { PhaseDone } from "../src/phase-checks.js";
import { PhaseDoneCard, PhaseDoneFor } from "../src/renderer/handoff/PhaseDoneCard.js";

afterEach(cleanup);

const NOW = Date.parse("2026-12-16T10:01:00.000Z");
const done: PhaseDone = {
  phase: 2,
  name: "Payment service",
  file: "plan.md",
  ticked: true,
  tests: { command: "npm test", passed: true, count: 212, at: NOW - 60_000 },
  uncommitted: 0,
  pull: { number: 48, url: "https://github.com/acme/shop/pull/48" },
  tokens: 612_400,
};

const lines = () => screen.getAllByRole("listitem").map((li) => li.textContent);

describe("the Phase done card", () => {
  it("shows MoonVane's checks and the tokens the session holds", () => {
    render(<PhaseDoneCard done={done} now={NOW} onWrite={vi.fn()} onKeep={vi.fn()} onCompact={vi.fn()} />);
    expect(screen.getByRole("region", { name: "Phase 2 · Payment service is done" })).toBeTruthy();
    expect(lines()).toEqual([
      "✓Passed: plan.md ticks phase 2",
      "✓Passed: Tests passed 1m ago · 212",
      "✓Passed: Nothing left uncommitted · PR 48 open",
    ]);
    expect(screen.getByText(/^This session holds 612k tokens\./)).toBeTruthy();
  });

  it("says what isn't done, and leaves out a pull request nothing could tell", () => {
    const failing = { ...done, ticked: false, tests: null, uncommitted: 3, pull: null };
    render(<PhaseDoneCard done={failing} now={NOW} onWrite={vi.fn()} onKeep={vi.fn()} onCompact={vi.fn()} />);
    expect(lines()).toEqual([
      "✗Not passed: plan.md doesn't tick phase 2",
      "✗Not passed: No test run in this session",
      "✗Not passed: 3 paths uncommitted",
    ]);
  });

  it("puts an open pull request on its own line when paths are left uncommitted", () => {
    render(
      <PhaseDoneCard
        done={{ ...done, uncommitted: 1 }}
        now={NOW}
        onWrite={vi.fn()}
        onKeep={vi.fn()}
        onCompact={vi.fn()}
      />,
    );
    expect(lines().slice(2)).toEqual(["✗Not passed: 1 path uncommitted", "✓Passed: PR 48 open"]);
  });

  it("writes the handoff from its button or ⌘↵ inside it", () => {
    const onWrite = vi.fn();
    render(<PhaseDoneCard done={done} now={NOW} mac={true} onWrite={onWrite} onKeep={vi.fn()} onCompact={vi.fn()} />);
    const write = screen.getByRole("button", { name: /^Write the handoff/ });
    expect(write.textContent).toBe("Write the handoff⌘↵");
    fireEvent.click(write);
    fireEvent.keyDown(screen.getByRole("button", { name: "Keep going here" }), { key: "Enter", metaKey: true });
    expect(onWrite).toHaveBeenCalledTimes(2);
  });

  it("shows Ctrl↵ instead of ⌘↵ off macOS", () => {
    render(<PhaseDoneCard done={done} now={NOW} mac={false} onWrite={vi.fn()} onKeep={vi.fn()} onCompact={vi.fn()} />);
    const write = screen.getByRole("button", { name: /^Write the handoff/ });
    expect(write.textContent).toBe("Write the handoffCtrl↵");
    expect(document.body.textContent).not.toContain("⌘");
  });

  it("comes when a phase ends and goes for Keep going here or Compact instead, until the next phase", () => {
    let push: (d: PhaseDone | null) => void = () => {};
    const onCompact = vi.fn();
    const watch = (fn: (d: PhaseDone | null) => void) => {
      push = fn;
      fn(null);
      return () => {};
    };
    render(<PhaseDoneFor watch={watch} onWrite={vi.fn()} onCompact={onCompact} />);
    expect(screen.queryByRole("region")).toBeNull();
    act(() => push(done));
    fireEvent.click(screen.getByRole("button", { name: "Keep going here" }));
    expect(screen.queryByRole("region")).toBeNull();
    act(() => push({ ...done, phase: 3, name: "Checkout UI" }));
    fireEvent.click(screen.getByRole("button", { name: "Compact instead" }));
    expect(onCompact).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("region")).toBeNull();
  });
});
