// @vitest-environment jsdom
import "./setup-ui-sdk.js";
import { EMPTY_USAGE, type UsageInfo } from "@kladler/core/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LimitBanner } from "../src/renderer/usage/LimitBanner.js";
import { UsageMeters } from "../src/renderer/usage/UsageMeters.js";

afterEach(cleanup);

const NOW = 1_800_000_000_000;
const inHours = (h: number) => NOW / 1000 + h * 3600;

const spent = (costUsd: number, turns: number, rateLimits: UsageInfo["rateLimits"] = []): UsageInfo => ({
  ...EMPTY_USAGE,
  costUsd,
  turns,
  tokens: { input: 1000, output: 500, cacheRead: 0, cacheWrite: 0 },
  rateLimits,
});

describe("UsageMeters", () => {
  it("shows the plan's windows in the footer and opens their reset times and each session's use", () => {
    const sessions = [
      {
        id: "1",
        name: "kladler",
        usage: spent(0.4, 2, [
          { window: "five_hour", utilization: 42, resetsAt: inHours(2 + 10 / 60), status: "allowed" },
        ]),
      },
      { id: "2", name: "shop", usage: spent(1.25, 5) },
      { id: "3", name: "idle", usage: EMPTY_USAGE },
    ];
    render(<UsageMeters sessions={sessions} now={NOW} />);
    const trigger = screen.getByRole("button", { name: /^Usage and limits/ });
    expect(trigger.textContent).toBe("Usage and limits:5h 42% wk — ");
    fireEvent.click(trigger);
    expect(screen.getByRole("meter", { name: "5-hour limit used" }).getAttribute("aria-valuenow")).toBe("42");
    expect(screen.getByText("Resets in 2h 10m")).toBeTruthy();
    const rows = screen.getAllByRole("row").map((r) => r.textContent);
    expect(rows).toEqual(["shop1.5k tokens≈$1.25", "kladler1.5k tokens≈$0.40"]);
  });

  it("says when no plan limits have been reported and no turns have run", () => {
    render(<UsageMeters sessions={[{ id: "1", name: "a", usage: EMPTY_USAGE }]} now={NOW} />);
    fireEvent.click(screen.getByRole("button", { name: /^Usage and limits/ }));
    expect(screen.getByText(/No plan limits reported yet/)).toBeTruthy();
    expect(screen.getByText("No turns yet.")).toBeTruthy();
  });
});

describe("LimitBanner", () => {
  it("says which limit paused the sessions, until when, and what still works", () => {
    const usage = spent(1, 1, [
      { window: "five_hour", utilization: 100, resetsAt: inHours(2 + 10 / 60), status: "rejected" },
    ]);
    render(<LimitBanner usages={[EMPTY_USAGE, usage]} now={NOW} />);
    const text = screen.getByRole("status").textContent ?? "";
    expect(text).toMatch(/^You've reached your 5-hour limit\. Sessions pause until .+ \(in 2h 10m\)\./);
    expect(text).toContain("Reading, reviewing and answering still work.");
  });

  it("shows nothing while every window is allowed", () => {
    const { container } = render(<LimitBanner usages={[spent(1, 1)]} now={NOW} />);
    expect(container.textContent).toBe("");
  });
});
