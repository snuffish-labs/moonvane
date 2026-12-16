// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import type { Waiting } from "../src/needs-you.js";
import { Panel } from "../src/renderer/panel/Panel.js";

afterEach(cleanup);

const approval = (id: string): Waiting => ({
  sessionId: "1",
  since: 0,
  card: { id, kind: "approval", tool: "Bash", detail: "npm test", rule: null },
});

function panel(waiting: Waiting[], problem = "", took = true) {
  const props = { answer: vi.fn(async () => took), onOpen: vi.fn() };
  render(<Panel waiting={waiting} problem={problem} {...props} />);
  return props;
}

describe("the menu-bar answer panel", () => {
  it("answers the oldest card in place, and says how many more wait", () => {
    const { answer } = panel([approval("a"), approval("b")]);
    expect(screen.getAllByRole("region")).toHaveLength(1);
    expect(screen.getByText("1 more waiting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    // A double click sends one answer: the second would come back refused and read as a failure.
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    expect(answer.mock.calls).toEqual([[approval("a"), { decision: "allow" }]]);
  });

  it("lets a card be answered again when its answer didn't land", async () => {
    const { answer } = panel([approval("a")], "", false);
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    await Promise.resolve();
    await Promise.resolve();
    fireEvent.click(screen.getByRole("button", { name: /^Allow/ }));
    expect(answer).toHaveBeenCalledTimes(2);
  });

  it("opens the window on the card it shows, or on Needs you when nothing waits", () => {
    const { onOpen } = panel([approval("a")]);
    fireEvent.click(screen.getByRole("button", { name: "Open Klådler" }));
    cleanup();
    const empty = panel([]);
    expect(screen.getByText("Nothing needs you.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open Klådler" }));
    expect([onOpen.mock.calls, empty.onOpen.mock.calls]).toEqual([[["a"]], [[null]]]);
  });

  it("says why an answer didn't land", () => {
    panel([approval("a")], "That card was already answered or closed.");
    expect(screen.getByRole("alert").textContent).toBe("That card was already answered or closed.");
  });
});
