// @vitest-environment jsdom

import "../../helpers/setup-ui-sdk.js";
import { EMPTY_USAGE, type UsageInfo } from "@moonvane/core/protocol";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LimitBanner } from "../../../src/renderer/usage/LimitBanner.js";
import { UsageDetails } from "../../../src/renderer/usage/UsageDetails.js";
import { UsageMeters } from "../../../src/renderer/usage/UsageMeters.js";

afterEach(cleanup);

const NOW = 1_800_000_000_000;
const noDays = () => Promise.resolve([]);

const limitedUsage: UsageInfo = {
  ...EMPTY_USAGE,
  turns: 2,
  costUsd: 0.75,
  rateLimits: [{ window: "five_hour", utilization: 100, resetsAt: NOW / 1000 + 3600, status: "rejected" }],
};

describe("Rate limits capability gating", () => {
  it("hides UsageMeters when rateLimits prop is false", () => {
    const { container } = render(
      <UsageMeters
        sessions={[{ id: "1", name: "shop", usage: limitedUsage }]}
        now={NOW}
        spendByDay={noDays}
        warnAt={null}
        rateLimits={false}
      />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("hides UsageMeters when every open session has rateLimits: false", () => {
    const { container } = render(
      <UsageMeters
        sessions={[{ id: "1", name: "shop", usage: limitedUsage, rateLimits: false }]}
        now={NOW}
        spendByDay={noDays}
        warnAt={null}
      />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("shows UsageMeters when rateLimits is supported", () => {
    render(
      <UsageMeters
        sessions={[{ id: "1", name: "shop", usage: limitedUsage, rateLimits: true }]}
        now={NOW}
        spendByDay={noDays}
        warnAt={null}
      />,
    );
    expect(screen.getByRole("button", { name: /^Usage and limits/ })).toBeTruthy();
  });

  it("hides window bars in UsageDetails when rateLimits is false while keeping session spend", () => {
    render(
      <UsageDetails
        windows={[{ window: "five_hour", short: "5h limit", label: "5-hour", reading: null, status: undefined }]}
        sessions={[{ id: "1", name: "shop", usage: limitedUsage }]}
        now={NOW}
        spendByDay={noDays}
        warnAt={null}
        rateLimits={false}
      />,
    );
    expect(screen.queryByRole("meter")).toBeNull();
    expect(screen.queryByText(/No plan limits reported yet/)).toBeNull();
    expect(screen.getByText("By session")).toBeTruthy();
  });

  it("hides LimitBanner when rateLimits is false and shows it when true", () => {
    const { rerender } = render(<LimitBanner usages={[limitedUsage]} now={NOW} rateLimits={false} />);
    expect(screen.queryByRole("status")).toBeNull();
    rerender(<LimitBanner usages={[limitedUsage]} now={NOW} rateLimits />);
    expect(screen.getByRole("status").textContent).toContain("You've reached your");
  });

  it("scopes LimitBanner copy to Claude when another provider is active or default", () => {
    const { rerender } = render(<LimitBanner usages={[limitedUsage]} now={NOW} scopeProvider={false} />);
    expect(screen.getByRole("status").textContent).toContain("You've reached your 5-hour limit. Sessions pause");
    rerender(<LimitBanner usages={[limitedUsage]} now={NOW} scopeProvider />);
    expect(screen.getByRole("status").textContent).toContain(
      "You've reached your Claude 5-hour limit. Claude sessions pause",
    );
  });
});
