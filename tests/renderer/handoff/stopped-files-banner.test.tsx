// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoppedFilesBanner } from "../../../src/renderer/handoff/HandoffBanner.js";

afterEach(cleanup);

describe("StoppedFilesBanner (PL15)", () => {
  it("shows modified file count, first path summary, Keep and Revert actions, and answers ⌘↵", () => {
    const onKeep = vi.fn();
    const onRevert = vi.fn();
    render(
      <StoppedFilesBanner
        phase={3}
        fromPhase={2}
        files={["src/receipts.ts", "src/tax.ts", "src/cart.ts", "tests/receipts.test.ts"]}
        edit={true}
        mac={true}
        onKeep={onKeep}
        onRevert={onRevert}
      />,
    );
    expect(screen.getByRole("region", { name: "Phase 3 stopped — 4 files modified in the folder" })).toBeTruthy();
    expect(screen.getByText("src/receipts.ts +3")).toBeTruthy();
    expect(screen.getByText(/restarting from the Phase 2 handoff/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Revert Phase 3 edits" }));
    expect(onRevert).toHaveBeenCalledOnce();

    const keep = screen.getByRole("button", { name: /^Keep files & edit handoff/ });
    expect(keep.textContent).toBe("Keep files & edit handoff⌘↵");
    fireEvent.click(keep);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onKeep).toHaveBeenCalledTimes(2);
  });

  it("adapts wording for Stop (without Edit) and single modified file", () => {
    render(
      <StoppedFilesBanner
        phase={2}
        fromPhase={null}
        files={["src/index.ts"]}
        edit={false}
        mac={false}
        onKeep={vi.fn()}
        onRevert={vi.fn()}
      />,
    );
    expect(screen.getByRole("region", { name: "Phase 2 stopped — 1 file modified in the folder" })).toBeTruthy();
    expect(screen.getByText("src/index.ts")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Keep files/ }).textContent).toBe("Keep filesCtrl↵");
  });

  it("ignores ⌘↵ while focus is inside a text input or textarea", () => {
    const onKeep = vi.fn();
    render(
      <>
        <StoppedFilesBanner
          phase={3}
          fromPhase={2}
          files={["src/a.ts"]}
          edit={false}
          mac={true}
          onKeep={onKeep}
          onRevert={vi.fn()}
        />
        <textarea aria-label="composer" />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText("composer"), { key: "Enter", metaKey: true });
    expect(onKeep).not.toHaveBeenCalled();
  });
});
