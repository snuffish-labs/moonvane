// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { SessionFolder } from "../../../src/main/sessions/session-folder.js";
import { HistoryView } from "../../../src/renderer/history/HistoryView.js";
import { Home, type HomeProps, useHomeDraft } from "../../../src/renderer/home/Home.js";
import { NewPlanSheet } from "../../../src/renderer/new-plan/NewPlanSheet.js";
import type { HistoryBridge, PastSession } from "../../../src/shared/ipc.js";

afterEach(cleanup);

function HomeHarness({
  readFolder,
  onStart,
  onNewPlan = vi.fn(),
}: {
  readFolder: HomeProps["readFolder"];
  onStart: HomeProps["onStart"];
  onNewPlan?: HomeProps["onNewPlan"];
}) {
  const draft = useHomeDraft();
  return (
    <Home
      mac
      draft={draft}
      lastFolder="/work/shop-web"
      recent={[{ path: "/work/shop-web", name: "shop-web", sessions: 1, lastUsed: 1 }]}
      defaultModel="Opus 4.6"
      covered={false}
      pickFolder={vi.fn(async () => null)}
      readFolder={readFolder}
      readFiles={vi.fn(async () => [])}
      onStart={onStart}
      onLibrary={vi.fn()}
      earlyStart={{ set: vi.fn(async () => undefined), onChange: () => () => undefined }}
      onSchedule={vi.fn(async () => null)}
      busy={[]}
      onRunPlan={vi.fn(async () => undefined)}
      onNewPlan={onNewPlan}
      onOpenCloud={vi.fn(async () => undefined)}
      openPlans={vi.fn(async () => [])}
      onReview={vi.fn(async () => undefined)}
      onContinue={vi.fn(async () => undefined)}
      onResume={vi.fn()}
    />
  );
}

describe("Home worktree base picker (plan WM3)", () => {
  it("shows Branch base picker when New worktree is active and passes 'default' on start", async () => {
    const folder: SessionFolder = {
      branch: "feature/wip",
      uncommitted: 0,
      files: [],
      earlier: 0,
      last: null,
      worktree: {
        always: true,
        beside: [],
        brings: { names: [], more: 0 },
        misses: { names: [], more: 0 },
        defaultBranch: "main",
      },
    };
    const onStart = vi.fn<HomeProps["onStart"]>(async () => undefined);
    render(<HomeHarness readFolder={async () => folder} onStart={onStart} />);

    const trigger = await screen.findByRole("button", { name: /Branch base: from feature\/wip/i });
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("menuitem", { name: /from main/i }));

    expect(await screen.findByText(/On a new branch from latest main named after your message/i)).toBeTruthy();

    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "Fix checkout rounding" } });
    fireEvent.keyDown(box, { key: "Enter" });

    await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    expect(onStart.mock.calls[0]?.[2]).toBe("worktree");
    expect(onStart.mock.calls[0]?.[3]).toBe("default");
  });
});

describe("NewPlanSheet worktree option (plan WM3)", () => {
  it("shows Start in a new worktree in git folders and passes worktree=true when checked", async () => {
    const start = vi.fn<Parameters<typeof NewPlanSheet>[0]["start"]>(async () => undefined);
    render(
      <NewPlanSheet
        mac
        folder="shop-web"
        from={null}
        picks={{ mode: null, model: null }}
        goal=""
        defaultModel="Opus 4.6"
        initialWorktree
        ending={async () => ({ phaseEnd: "ask", git: true })}
        draftFrom={async () => null}
        change={async () => null}
        cancelDraft={vi.fn()}
        save={async () => "/work/shop-web/docs/plans/demo.md"}
        onSaved={vi.fn()}
        start={start}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Write it myself/i }));
    const checkbox = (await screen.findByRole("checkbox", { name: /Start in a new worktree/i })) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    fireEvent.change(screen.getByRole("textbox", { name: "Plan name" }), { target: { value: "Checkout refresh" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Phase 1" }), { target: { value: "Wire backend" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Phase 1, step 1" }), {
      target: { value: "Add IPC handler" },
    });

    fireEvent.click(screen.getByRole("button", { name: /^Start phase 1/ }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(start.mock.calls[0]?.[4]).toBe(true);
  });
});

describe("HistoryView Switch folder to branch (plan WM3)", () => {
  const session: PastSession = {
    sessionId: "a1b2c3d4-0000-4000-8000-000000000001",
    cwd: "/profile/worktrees/shop-web/fix-checkout",
    title: "Fix checkout flow",
    lastModified: Date.now() - 60_000,
    gitBranch: "fix-checkout",
    screens: 0,
    decisions: 0,
    repository: "/work/shop-web",
    place: null,
  };

  function makeHistory(checkoutBranch: HistoryBridge["checkoutBranch"]): HistoryBridge {
    return {
      list: vi.fn(async () => [session]),
      screens: vi.fn(async () => []),
      decisions: vi.fn(async () => []),
      plans: vi.fn(async () => []),
      search: vi.fn(async () => []),
      reopen: vi.fn(async () => "s1"),
      continueFrom: vi.fn(async () => "s2"),
      bringBack: vi.fn(async () => undefined),
      checkoutBranch,
      kept: vi.fn(async () => ({})),
      archived: vi.fn(async () => []),
      archive: vi.fn(async () => []),
      around: vi.fn(async () => ({ before: [], after: [] })),
      preview: vi.fn(async () => ({ first: "Fix checkout", recent: [] })),
    };
  }

  it("switches folder to the session branch from the preview button and reports errors", async () => {
    const checkoutBranch = vi
      .fn<HistoryBridge["checkoutBranch"]>()
      .mockResolvedValueOnce({ folder: "/work/shop-web", branch: "fix-checkout" })
      .mockRejectedValueOnce(
        new Error("Cannot switch shop-web to fix-checkout: commit or stash uncommitted changes first."),
      );

    render(
      <HistoryView
        mac
        synced
        now={Date.now()}
        only={null}
        onPlaces={vi.fn()}
        at={{ scope: "all", query: "", picked: null, asked: 0 }}
        onAt={vi.fn()}
        history={makeHistory(checkoutBranch)}
        handoff={{ start: vi.fn(), ask: vi.fn() }}
        onReopened={vi.fn()}
        onNew={vi.fn()}
        start={vi.fn(async () => "s3")}
      />,
    );

    const btn = await screen.findByRole("button", { name: "Switch folder to branch" });
    fireEvent.click(btn);
    await waitFor(() => expect(checkoutBranch).toHaveBeenCalledWith(session.sessionId));
    expect(await screen.findByText(/Switched shop-web to fix-checkout/i)).toBeTruthy();

    fireEvent.click(btn);
    expect(await screen.findByText(/commit or stash uncommitted changes first/i)).toBeTruthy();
  });
});
