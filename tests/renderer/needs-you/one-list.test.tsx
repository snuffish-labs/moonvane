// @vitest-environment jsdom
import type { Builds, Discussions, ReviewPush } from "@moonvane/azure-devops/protocol";
import { cleanup, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { Alerts, type TrayEntry } from "../../../src/main/needs-you/alerts.js";
import { Entries } from "../../../src/main/needs-you/entries.js";
import { NeedsYou } from "../../../src/renderer/needs-you/NeedsYou.js";
import { Panel } from "../../../src/renderer/panel/Panel.js";
import type { Waiting } from "../../../src/shared/cards.js";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings.js";

const at = "2026-12-20T09:00:00Z";
const read = { at, error: null, signInRefused: false, offline: false, next: null } as const;
const approval = (sessionId: string): Waiting => ({
  ...{ sessionId, since: Date.parse(at) },
  card: { id: `a${sessionId}`, kind: "approval", tool: "Bash", detail: "npm test", rule: null },
});
const mentions: Discussions = {
  ...{ ...read, state: "synced", failures: [] },
  items: [
    {
      ...{ organization: "shop", project: "Payments", id: 9012, type: "Task", title: "Retry", comments: [], url: "" },
      ...{ waits: "you", with: { name: "Anna L." }, mention: "new" },
      comment: { id: 1, author: { name: "Anna L." }, text: "In which language?", created: at },
    },
  ],
};
const failed: Builds = {
  ...{ ...read, state: "synced", failures: [] },
  items: [
    {
      ...{ organization: "shop", project: "Payments", repositoryId: "r1", repository: "api", id: 5, pipeline: "web" },
      ...{ items: [], pull: null, branch: "feature/mask-logs", commit: "a".repeat(40), finished: at, cause: null },
      ...{ url: "https://dev.azure.com/shop/p1/_build/results?buildId=5", step: null },
    },
  ],
};
const push: ReviewPush = { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at };
const name = (id: string) => (id === "3" ? "Refund review" : `Session ${id}`);

it("shows all that waits in the same order and number in Needs you, the panel, the menu bar and the Dock", () => {
  let tray: { count: number; entries: readonly TrayEntry[] } | undefined;
  let badge = 0;
  const nothing = () => undefined;
  const alerts = new Alerts({
    ...{ showNotice: () => null, setDockIcon: nothing, bounceDock: nothing, chime: nothing, jumpTo: nothing },
    setBadge: (count) => (badge = count),
    updateTray: (count, entries) => (tray = { count, entries }),
    ...{ windowState: () => null, isAnyWindowFocused: () => true, isDark: () => true },
    readSettings: () => ({ ...DEFAULT_SETTINGS, sound: "off" }),
    ...{ sessionName: name, card: nothing, answerCard: () => false, now: () => new Date(at) },
  });
  const list = new Entries((change) => alerts.onEntriesChanged(change), name);
  // Each source hands over its own, in no order that says how they stand together.
  list.onComments(
    [
      {
        ...{ organization: "shop", repositoryId: "r1", pull: 42, title: "Billing", thread: 7, comment: 1 },
        ...{ author: "Jonas B.", text: "Why retry?", path: null, line: null, published: at },
      },
    ],
    [],
  );
  list.onSessions([{ id: "1" }, { id: "2" }, { id: "3", push }]);
  list.onBuilds(failed);
  list.onDiscussions(mentions, []);
  list.onCards([approval("1"), approval("2")], []);

  const inOrder = ["Session 1", "Session 2", "#9012", "feature/mask-logs", "Refund review", "!42"];
  const orderIn = (text: string) =>
    inOrder.filter((says) => text.includes(says)).sort((a, b) => text.indexOf(a) - text.indexOf(b));
  expect([badge, tray?.count, list.list.length]).toEqual([6, 6, 6]);
  expect(tray?.entries.flatMap((e) => orderIn(e.label))).toEqual(inOrder);

  const { container } = render(
    <NeedsYou
      queue={list.list}
      {...{ filter: "all", onFilter: nothing, mac: true, now: Date.parse(at) }}
      {...{ sending: [], asked: [], decided: [], earlier: [], said: "", open: null, buildsTrouble: null }}
      {...{ sessionName: name, onOpen: nothing, answer: nothing, undo: nothing, onShowSession: nothing }}
      {...{ onHandOff: nothing, onNewSession: nothing, onAnswerInChat: nothing, onLook: nothing, onFix: nothing }}
      {...{ onOpenItem: nothing, onNotNow: nothing, onOpenComment: nothing, onReopen: nothing }}
    />,
  );
  expect(screen.getByRole("radio", { name: "All 6" })).toBeTruthy();
  expect(orderIn(container.textContent ?? "")).toEqual(inOrder);
  cleanup();

  const sessionOf = (id: string) => ({ name: name(id), cwd: "/work" });
  const panel = render(
    <Panel waiting={list.list} sessionOf={sessionOf} answer={async () => false} onOpen={nothing} problem="" />,
  ).container;
  expect(screen.getByText("5 more waiting")).toBeTruthy();
  // The panel answers one card at a time, so the second waits behind Skip.
  expect(orderIn(panel.textContent ?? "")).toEqual(inOrder.filter((says) => says !== "Session 2"));
});
