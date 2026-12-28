// @vitest-environment jsdom
import type { InboxPull, LatePush, PullIteration, PushRange } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bothInboxes } from "../../../src/renderer/pulls/host.js";
import { useUnseen } from "../../../src/renderer/pulls/late-push.js";
import { leadOf } from "../../../src/renderer/pulls/lead.js";
import { byNext, standingOf } from "../../../src/renderer/pulls/next.js";
import { lateDiff, lateList, latePush, latePushList } from "../../helpers/late-pushes.js";
import { PullsView } from "../../helpers/pulls-view.js";
import "../../helpers/setup-ui-sdk.js";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const ID = 1477;
const NAME = "Receipt email: show VAT per line";
const mine = (late: InboxPull["late"] = latePush(NOW), over: Partial<InboxPull> = {}): InboxPull => {
  const pull = lateList(NOW, late).find((p) => p.id === ID);
  if (!pull) throw new Error("the example has your approved pull request");
  return { ...pull, ...over };
};
const rowOf = (pull: InboxPull) => {
  const [entry] = byNext([pull], NOW);
  return `${entry?.group}: ${entry?.reason?.text}`;
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("your approved pull request that someone else pushed to", () => {
  it("needs you, and says whose push it was as far as the host tells", () => {
    const row = (over: Partial<LatePush>) => rowOf(mine(latePush(NOW, over)));
    expect(row({})).toBe("stuck: Jonas pushed after the approval");
    expect(row({ by: ["Jonas B.", "Lind, Eva"] })).toBe("stuck: Jonas and Eva pushed after the approval");
    expect(row({ by: ["A", "B", "C"] })).toBe("stuck: 3 people pushed after the approval");
    expect(row({ pushed: false })).toBe("stuck: New commit by Jonas after the approval");
    expect(row({ pushed: false, commits: 2 })).toBe("stuck: New commits by Jonas after the approval");
  });

  it("is ready without one, and is ready with a word about it when that isn't known", () => {
    const { late: _, ...plain } = mine();
    expect(rowOf(plain)).toBe("ready: Approved, build passed");
    const unknown = mine({ error: "503 Busy" });
    expect(rowOf(unknown)).toBe("ready: Approved, pushes since not known");
    expect(byNext([unknown], NOW)[0]?.reason?.tone).toBeNull();
    expect(standingOf(unknown, []).last).toEqual({ text: "Approved, pushes since not known", state: null });
  });

  it("says first what stops it harder, and what it still waits for", () => {
    expect(rowOf(mine(latePush(NOW), { conflicts: true }))).toBe("stuck: Conflicts with main");
    expect(rowOf(mine(latePush(NOW), { conflicts: null }))).toBe("others: Approved, not checked for conflicts yet");
  });

  it("is counted among yours that need you", () => {
    expect(leadOf(byNext([mine()], NOW), [], true).sub).toBe("Yours has a push after the approval.");
  });
});

/** Pull requests as the window has it: what you have seen is left out of the inbox. */
function Shown(props: {
  pulls: InboxPull[];
  diff: (pull: unknown, range?: PushRange) => Promise<(typeof lateDiff)[]>;
  iterations: () => Promise<PullIteration[]>;
}) {
  const inbox = useUnseen(
    bothInboxes(
      { state: "synced", at: "2026-12-17T11:58:00Z", pulls: props.pulls, failures: [], error: null },
      { state: "off" },
    ),
  );
  const nope = () => Promise.reject(new Error("not part of this test"));
  return (
    <PullsView
      {...{ inbox, now: NOW, diff: props.diff, iterations: props.iterations, starting: [] }}
      {...{ onReviewing: vi.fn(), onSignIn: vi.fn(), onSyncNow: vi.fn(), onMergeFailed: vi.fn() }}
      {...{ startStep: vi.fn(), startOwn: vi.fn(), pushRead: nope, post: nope, merge: nope }}
      lines={() => Promise.resolve([])}
      threads={() => Promise.resolve([])}
      yours={{
        ...{ fix: nope, reply: nope, push: nope, bringIn: nope, askReReview: nope, fixBuild: nope },
        ...{ failedBuilds: [], buildsTrouble: null, onOpenSession: vi.fn(), ringOf: () => "working" },
        fixState: () => Promise.resolve(null),
        suggest: () => Promise.resolve([]),
        seen: () => Promise.resolve(),
        read: () => Promise.resolve(),
      }}
    />
  );
}

describe("See the push", () => {
  const show = (over: Partial<Parameters<typeof Shown>[0]> = {}) => {
    const diff = vi.fn(async () => [lateDiff]);
    const props = { pulls: [mine()], diff, iterations: async () => latePushList, ...over };
    const shown = render(<Shown {...props} />);
    return { diff, again: (pulls: InboxPull[]) => shown.rerender(<Shown {...props} pulls={pulls} />) };
  };
  const see = () => fireEvent.click(screen.getByRole("button", { name: /^See the push/ }));

  it("stands before Merge…, over what was pushed and what was approved", () => {
    show();
    const panel = within(screen.getByRole("region", { name: /^Yours, needs you/ }));
    const buttons = panel.getAllByRole("button").map((b) => b.textContent);
    expect(buttons.shift()).toContain(NAME);
    expect(buttons).toEqual(["See the push↵", "Merge…M", "Start review"]);
    expect(panel.getByText("Jonas pushed 1 commit after they approved.")).toBeTruthy();
    expect(panel.getByText(/“Round VAT on each line”, 20 minutes ago\./)).toBeTruthy();
    expect(panel.getByText("Sara and Mikael approved the version before it")).toBeTruthy();
    expect(panel.getByText("Once you have seen it, it goes back to Ready to merge.")).toBeTruthy();
  });

  it("shows only the pushes since the approval, and then it is ready until the next one", async () => {
    const { diff, again } = show();
    see();
    await screen.findByText("Iteration 2 → 3");
    await screen.findAllByText("vat.ts");
    // Every change isn't read on the way.
    expect(diff.mock.calls.map((c: unknown[]) => c[1])).toEqual([{ from: 2, to: 3 }]);
    fireEvent.click(screen.getByRole("button", { name: /^Pull requests/ }));
    expect(screen.getAllByText("Approved, build passed").length).toBeGreaterThan(0);
    again([mine(latePush(NOW, { head: "next" }), { head: "next" })]);
    expect(screen.getAllByText("Jonas pushed after the approval").length).toBeGreaterThan(0);
  });

  it("doesn't count as seen while its changes can't be read", async () => {
    show({ diff: () => Promise.reject(new Error("503 Busy")) });
    see();
    await screen.findByText(/Couldn't read the changes/);
    fireEvent.click(screen.getByRole("button", { name: /^Pull requests/ }));
    expect(screen.getAllByText("Jonas pushed after the approval").length).toBeGreaterThan(0);
  });

  it("shows every change and says why when the approved commit isn't among the pushes", async () => {
    const { diff } = show({ iterations: async () => latePushList.slice(2) });
    see();
    expect(await screen.findByText(/Couldn't find the push that was approved, so this is every change/)).toBeTruthy();
    expect(diff.mock.calls.map((c: unknown[]) => c[1])).toEqual([undefined]);
  });

  it("says when it can't keep that you saw it", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("the disk is full");
    });
    show();
    see();
    expect(await screen.findByText(/Couldn't keep that you have seen this push: the disk is full/)).toBeTruthy();
  });

  it("asks you to look again when what was kept can't be read", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    localStorage.setItem("moonvane.pushesSeen", "{ half");
    show();
    expect(screen.getAllByText("Jonas pushed after the approval").length).toBeGreaterThan(0);
  });
});
