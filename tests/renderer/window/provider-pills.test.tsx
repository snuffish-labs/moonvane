// @vitest-environment jsdom

import "../../helpers/setup-ui-sdk.js";
import type { ProviderId } from "@moonvane/core/protocol";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSessionDrag } from "../../../src/renderer/window/drag.js";
import { useRowOrder } from "../../../src/renderer/window/row-order.js";
import { oneRowEach } from "../../../src/renderer/window/sessions.js";
import { Window as Bare, type SessionEntry } from "../../../src/renderer/window/Window.js";
import { DEFAULT_SETTINGS, vimOf } from "../../../src/shared/settings.js";
import { groupsWith } from "../../helpers/groups.js";
import { routeTo } from "../../helpers/routes.js";
import { rowActions } from "../../helpers/row-actions.js";

afterEach(cleanup);

const VIM = { ...vimOf(DEFAULT_SETTINGS), leaderPause: 0 as const };

function entry(id: string, name: string, provider?: ProviderId): SessionEntry {
  return {
    id,
    name,
    ...(provider && { provider }),
    ring: "idle",
    status: "Idle",
    age: "now",
    path: `~/work/${name}`,
  };
}

function SidebarHarness({
  entries,
  defaultProvider = "claude",
}: {
  entries: SessionEntry[];
  defaultProvider?: ProviderId;
}) {
  const rows = oneRowEach(entries);
  const drag = useSessionDrag(vi.fn());
  const groups = groupsWith();
  const order = useRowOrder(
    rows,
    drag,
    vi.fn(async () => true),
    null,
    groups,
  );
  return (
    <Bare
      mac
      defaultProvider={defaultProvider}
      rows={order.rows}
      order={order}
      clear={{ count: () => 0, open: vi.fn() }}
      groups={groups}
      waiting={0}
      pulls={0}
      work={0}
      workStatus=""
      workCrumb={null}
      pullsStatus={null}
      pullsCrumb={null}
      zen={null}
      route={routeTo({ view: "home" })}
      behind={routeTo({ view: "home" })}
      go={vi.fn()}
      onPick={vi.fn()}
      onNext={vi.fn()}
      onWay={() => false}
      ways={{ back: false, forward: false }}
      onSideButton={() => () => undefined}
      onNew={vi.fn()}
      onLibrary={vi.fn()}
      onDropFolder={vi.fn()}
      drag={drag}
      onShortcuts={vi.fn()}
      onPalette={vi.fn()}
      onTheme={vi.fn()}
      onZoom={vi.fn()}
      onSettings={vi.fn()}
      onTour={vi.fn()}
      onSetup={vi.fn()}
      tourCrumb=""
      vim={VIM}
      onFeedback={vi.fn()}
      onRename={vi.fn()}
      onMarkDone={vi.fn()}
      onArchive={vi.fn()}
      onHandOff={vi.fn()}
      onPanes={vi.fn()}
      rowActions={rowActions()}
      notice={null}
      onNotice={vi.fn()}
      messages={[]}
      banner={null}
      sessionMenu={null}
      setup={null}
      scheduled={null}
      newerBuild={null}
      meters={null}
    >
      <div />
    </Bare>
  );
}

describe("Sidebar conditional provider pills (Direction E)", () => {
  it("shows zero pills when all open sessions are Claude", () => {
    render(<SidebarHarness entries={[entry("1", "shop-web", "claude"), entry("2", "checkout-api")]} />);
    expect(document.querySelectorAll(".kd-provider-badge")).toHaveLength(0);
  });

  it("shows zero pills when all open sessions are Antigravity even if defaultProvider is Claude", () => {
    render(
      <SidebarHarness
        defaultProvider="claude"
        entries={[entry("1", "shop-web", "antigravity"), entry("2", "checkout-api", "antigravity")]}
      />,
    );
    expect(document.querySelectorAll(".kd-provider-badge")).toHaveLength(0);
  });

  it("shows a pill ONLY on non-default rows when 2+ providers run simultaneously (default Claude)", () => {
    render(
      <SidebarHarness
        defaultProvider="claude"
        entries={[
          entry("1", "Refund emails", "claude"),
          entry("2", "Retry failed webhooks", "antigravity"),
          entry("3", "Gift card codes"),
        ]}
      />,
    );
    const pills = [...document.querySelectorAll(".kd-provider-badge")];
    expect(pills).toHaveLength(1);
    expect(pills[0]?.textContent).toBe("Antigravity");
    const retryRow = screen.getByRole("button", { name: /Retry failed webhooks/ });
    expect(retryRow.querySelector(".kd-provider-badge")?.textContent).toBe("Antigravity");
    expect(screen.getByRole("button", { name: /Refund emails/ }).querySelector(".kd-provider-badge")).toBeNull();
    expect(screen.getByRole("button", { name: /Gift card codes/ }).querySelector(".kd-provider-badge")).toBeNull();
  });

  it("shows a Claude pill ONLY on Claude rows when 2+ providers run and defaultProvider is Antigravity", () => {
    render(
      <SidebarHarness
        defaultProvider="antigravity"
        entries={[entry("1", "Refund emails", "claude"), entry("2", "Retry failed webhooks", "antigravity")]}
      />,
    );
    const pills = [...document.querySelectorAll(".kd-provider-badge")];
    expect(pills).toHaveLength(1);
    expect(pills[0]?.textContent).toBe("Claude");
    expect(screen.getByRole("button", { name: /Refund emails/ }).querySelector(".kd-provider-badge")?.textContent).toBe(
      "Claude",
    );
    expect(
      screen.getByRole("button", { name: /Retry failed webhooks/ }).querySelector(".kd-provider-badge"),
    ).toBeNull();
  });
});
