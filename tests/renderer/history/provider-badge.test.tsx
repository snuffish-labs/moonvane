// @vitest-environment jsdom

import "../../helpers/setup-ui-sdk.js";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HistoryView } from "../../../src/renderer/history/HistoryView.js";
import { HISTORY_START } from "../../../src/renderer/history/place.js";
import type { HistoryBridge, PastSession } from "../../../src/shared/ipc.js";

afterEach(cleanup);

const NOW = Date.UTC(2027, 0, 2, 12);

const past = (id: string, title: string, provider?: "claude" | "antigravity"): PastSession => ({
  sessionId: id,
  title,
  cwd: "/work/shop-web",
  lastModified: NOW - 3_600_000,
  gitBranch: "main",
  screens: 0,
  decisions: 0,
  repository: "/work/shop-web",
  place: { id: "/work/shop-web", name: "shop-web" },
  ...(provider && { provider }),
});

function fakeHistory(list: PastSession[]): HistoryBridge {
  return {
    list: vi.fn(async () => list),
    search: vi.fn(async () => []),
    preview: vi.fn(async () => ({ first: "Hello", recent: [] })),
    reopen: vi.fn(async () => "opened-1"),
    continueFrom: vi.fn(async () => "cont-1"),
    around: vi.fn(async () => ({ before: [], after: [] })),
    screens: vi.fn(async () => []),
    decisions: vi.fn(async () => []),
    plans: vi.fn(async () => []),
    kept: vi.fn(async () => ({})),
    archived: vi.fn(async () => []),
    archive: vi.fn(async () => []),
    bringBack: vi.fn(async () => undefined),
    checkoutBranch: vi.fn(async () => ({ folder: "/work/shop-web", branch: "main" })),
  };
}

function Harness({
  sessions,
  defaultProvider,
}: {
  sessions: PastSession[];
  defaultProvider: "claude" | "antigravity";
}) {
  const [at, setAt] = useState(HISTORY_START);
  return (
    <HistoryView
      history={fakeHistory(sessions)}
      handoff={{ ask: vi.fn(async () => ""), start: vi.fn(async () => ({ id: "1", message: "" })) }}
      synced
      mac
      now={NOW}
      only={null}
      onPlaces={vi.fn()}
      start={vi.fn(async () => "new-1")}
      onReopened={vi.fn()}
      onNew={vi.fn()}
      at={at}
      onAt={setAt}
      defaultProvider={defaultProvider}
    />
  );
}

describe("History non-default provider badge", () => {
  it("shows an Antigravity pill on Antigravity past sessions and no pill on Claude sessions when default is Claude", async () => {
    render(
      <Harness
        defaultProvider="claude"
        sessions={[past("s1", "Audit checkout flow", "antigravity"), past("s2", "Fix tax rounding", "claude")]}
      />,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Audit checkout flow" })).toBeTruthy());

    const list = document.querySelector(".kd-history-list");
    const listBadges = [...(list?.querySelectorAll(".kd-provider-badge") ?? [])];
    expect(listBadges).toHaveLength(1);
    expect(listBadges[0]?.textContent).toBe("Antigravity");

    // Preview for selected Antigravity row also carries the non-default badge.
    const preview = screen.getByRole("complementary", { name: "Preview" });
    expect(preview.querySelector(".kd-provider-badge")?.textContent).toBe("Antigravity");
  });

  it("shows a Claude pill on Claude past sessions and no pill on Antigravity sessions when default is Antigravity", async () => {
    render(
      <Harness
        defaultProvider="antigravity"
        sessions={[past("s1", "Audit checkout flow", "antigravity"), past("s2", "Fix tax rounding", "claude")]}
      />,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Fix tax rounding" })).toBeTruthy());

    const list = document.querySelector(".kd-history-list");
    const listBadges = [...(list?.querySelectorAll(".kd-provider-badge") ?? [])];
    expect(listBadges).toHaveLength(1);
    expect(listBadges[0]?.textContent).toBe("Claude");
  });
});
