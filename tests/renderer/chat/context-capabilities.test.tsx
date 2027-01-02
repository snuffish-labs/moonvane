// @vitest-environment jsdom

import "../../helpers/setup-ui-sdk.js";
import type { ContextParts } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlanStrip } from "../../../src/renderer/chat/PlanStrip.js";

afterEach(cleanup);

const PARTS: ContextParts = {
  loaded: [{ id: "system_prompt", name: "System prompt", tokens: 3200, about: null }],
  conversation: { tokens: 40_000, claude: 10_000, yours: 500, results: 29_500, tools: [] },
};

const BASE = {
  plan: null,
  warnAt: null,
  pane: false,
  onPane: vi.fn(),
  covered: false,
  pull: null,
  onOpenPull: vi.fn(),
  opened: null,
  onGoToPull: vi.fn(),
  onItsWay: null,
  onLanding: vi.fn(),
  merged: null,
  onArchive: vi.fn(),
  live: true,
  onCompact: vi.fn(),
  onReadAgain: vi.fn(),
  context: { tokens: 43_200, max: 200_000, percent: 21.6, autoCompact: null, parts: PARTS },
};

describe("PlanStrip / ContextDetails capability gating", () => {
  it("shows full category breakdown when contextParts is true", async () => {
    render(<PlanStrip {...BASE} contextParts />);
    fireEvent.click(screen.getByRole("button", { name: /^Context / }));
    expect(await screen.findByText("The conversation")).toBeTruthy();
    expect(screen.getByText("Loaded before you write")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Compact context" })).toBeTruthy();
  });

  it("hides category breakdown and shows total room note when contextParts is false", async () => {
    render(<PlanStrip {...BASE} contextParts={false} />);
    fireEvent.click(screen.getByRole("button", { name: /^Context / }));
    expect(await screen.findByText(/Category breakdown isn't reported by this provider/)).toBeTruthy();
    expect(screen.getByText(/About 157k left/)).toBeTruthy();
    expect(screen.queryByText("The conversation")).toBeNull();
    expect(screen.queryByText("Loaded before you write")).toBeNull();
    expect(screen.queryByRole("button", { name: "Compact context" })).toBeNull();
  });
});
