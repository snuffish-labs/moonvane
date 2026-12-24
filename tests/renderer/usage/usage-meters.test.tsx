// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { EMPTY_USAGE, type UsageInfo } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LimitBanner } from "../../../src/renderer/usage/LimitBanner.js";
import { UsageMeters } from "../../../src/renderer/usage/UsageMeters.js";

afterEach(cleanup);

const NOW = 1_800_000_000_000;
const noDays = () => Promise.resolve([]);
const inHours = (h: number) => NOW / 1000 + h * 3600;

const spent = (costUsd: number, turns: number, rateLimits: UsageInfo["rateLimits"] = []): UsageInfo => ({
  ...EMPTY_USAGE,
  costUsd,
  turns,
  tokens: { input: 1000, output: 500, cacheRead: 0, cacheWrite: 0 },
  rateLimits,
});

describe("UsageMeters", () => {
  it("shows the plan's windows in the footer and opens their reset times and each session's use", async () => {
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
    render(<UsageMeters sessions={sessions} now={NOW} spendByDay={noDays} warnAt={null} />);
    const trigger = screen.getByRole("button", { name: /^Usage and limits/ });
    expect(trigger.textContent).toBe("Usage and limits:5h limit 42%week —");
    fireEvent.click(trigger);
    expect((await screen.findByRole("meter", { name: "5-hour limit used" })).getAttribute("aria-valuenow")).toBe("42");
    expect(screen.getByText("Resets in 2h 10m")).toBeTruthy();
    const rows = screen.getAllByRole("row").map((r) => r.textContent);
    expect(rows).toEqual(["shop1.5k tokens≈$1.25", "kladler1.5k tokens≈$0.40"]);
    expect(await screen.findByText("Nothing spent this week.")).toBeTruthy();
  });

  it("says when no plan limits have been reported and no turns have run", async () => {
    render(
      <UsageMeters
        sessions={[{ id: "1", name: "a", usage: EMPTY_USAGE }]}
        now={NOW}
        spendByDay={noDays}
        warnAt={null}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Usage and limits/ }));
    expect(await screen.findByText(/No plan limits reported yet/)).toBeTruthy();
    expect(screen.getByText("No turns yet.")).toBeTruthy();
  });
});

describe("UsageMeters warning level", () => {
  it("turns a meter amber at the level from Settings, and says where to change it", async () => {
    const usage = spent(1, 1, [{ window: "five_hour", utilization: 85, resetsAt: inHours(1), status: "allowed" }]);
    render(<UsageMeters sessions={[{ id: "1", name: "a", usage }]} now={NOW} spendByDay={noDays} warnAt={80} />);
    fireEvent.click(screen.getByRole("button", { name: /^Usage and limits/ }));
    expect((await screen.findByRole("meter", { name: "5-hour limit used" })).dataset.status).toBe("allowed_warning");
    expect(screen.getByText("Warns at 80%. Change it in Settings, Needs you & alerts.")).toBeTruthy();
    cleanup();
    render(<UsageMeters sessions={[{ id: "1", name: "a", usage }]} now={NOW} spendByDay={noDays} warnAt={null} />);
    fireEvent.click(screen.getByRole("button", { name: /^Usage and limits/ }));
    expect((await screen.findByRole("meter", { name: "5-hour limit used" })).dataset.status).toBe("allowed");
  });
});

describe("UsageMeters by day", () => {
  it("lists the week's spend from main, today and yesterday by name", async () => {
    const today = new Date(NOW);
    const day = (ago: number) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    const spendByDay = () =>
      Promise.resolve([
        { day: day(0), usd: 4.29 },
        { day: day(1), usd: 11.8 },
      ]);
    render(<UsageMeters sessions={[]} now={NOW} spendByDay={spendByDay} warnAt={null} />);
    fireEvent.click(screen.getByRole("button", { name: /^Usage and limits/ }));
    expect(await screen.findByText("Today")).toBeTruthy();
    expect(screen.getAllByRole("row").map((r) => r.textContent)).toEqual(["Today≈$4.29", "Yesterday≈$11.80"]);
  });

  it("says why the spend by day can't be shown", async () => {
    const spendByDay = () => Promise.reject(new Error("spend.json is not a map of day to dollars"));
    render(<UsageMeters sessions={[]} now={NOW} spendByDay={spendByDay} warnAt={null} />);
    fireEvent.click(screen.getByRole("button", { name: /^Usage and limits/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't read the spend by day: spend.json is not a map of day to dollars",
    );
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
