// @vitest-environment jsdom

import type {
  FailedBuild,
  Work,
  WorkItemDetails,
  WorkItemKey,
  WorkItemRow,
  WorkTrouble,
} from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import { groupWork, headline, workWords } from "../../../src/renderer/devops/groups.js";
import type { OpenItem } from "../../../src/renderer/devops/item/WorkItemPage.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";

afterEach(cleanup);

const NOW = Date.parse("2026-12-22T12:00:00Z");
const DAY = 24 * 60 * 60_000;

const item = (id: number, days: number, over: Partial<WorkItemRow> = {}): WorkItemRow => ({
  organization: "shop",
  project: "Payments",
  id,
  type: "Task",
  title: `Item ${id}`,
  state: "Doing",
  category: "inProgress",
  sprint: "Payments\\Sprint 51",
  changed: new Date(NOW - days * DAY).toISOString(),
  url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
  ...over,
});

const read = (
  items: WorkItemRow[],
  over: Partial<WorkTrouble & Pick<Extract<Work, { state: "synced" }>, "failures">> = {},
): Work =>
  ({
    state: "synced",
    at: new Date(NOW - 60_000).toISOString(),
    items,
    failures: [],
    error: null,
    signInRefused: false,
    offline: false,
    next: null,
    ...over,
  }) as Work;

/** The view as the window shows it, which keeps the open item. */
function View(props: Omit<ComponentProps<typeof DevOpsView>, "open" | "onOpen">) {
  const [open, setOpen] = useState<readonly OpenItem[]>([]);
  return <DevOpsView {...props} open={open} onOpen={setOpen} />;
}

function show(
  work: Work,
  sessions: SessionEntry[] = [],
  readItem: (key: WorkItemKey) => Promise<WorkItemDetails> = () => new Promise(() => {}),
) {
  const onSession = vi.fn();
  const onFix = vi.fn();
  const onReadNow = vi.fn();
  const onSignIn = vi.fn();
  const onStart = vi.fn();
  render(
    <View
      items={{ known: async () => null, read: readItem, picture: vi.fn(), start: vi.fn() }}
      work={work}
      now={NOW}
      onReadNow={onReadNow}
      onSignIn={onSignIn}
      onStart={onStart}
      sessions={sessions}
      onSession={onSession}
      onFix={onFix}
    />,
  );
  return { onReadNow, onSignIn, onStart, onSession, onFix };
}

// Outside the view, where the focus is when it has no row.
const press = () => fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });

it("starts a session from the row with the focus on S, and from none elsewhere", () => {
  const { onStart } = show(read([item(1, 1), item(2, 2)]));
  fireEvent.keyDown(document.body, { key: "s" });
  expect(onStart).not.toHaveBeenCalled();
  const row = screen.getByRole("button", { name: "Item 2" });
  act(() => row.focus());
  fireEvent.keyDown(row, { key: "s", ctrlKey: true });
  expect(onStart).not.toHaveBeenCalled();
  fireEvent.keyDown(row, { key: "s" });
  expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
});

const build = (id: number, branch: string): FailedBuild => ({
  ...{ organization: "shop", project: "Payments", id, pipeline: "shop-api", branch, commit: "c1", repositoryId: "r1" },
  finished: new Date(NOW - 25 * 60_000).toISOString(),
  url: `https://dev.azure.com/shop/Payments/_build/results?buildId=${id}`,
});

it("puts a failed build of your branch first, as the item the branch names, and fixes it on S", () => {
  const work = {
    ...read([item(9052, 1), item(905, 2)]),
    builds: {
      failed: [build(7, "feature/9052-mask-logs"), build(8, "tidy-up")],
      failures: [{ organization: "shop", error: "builds in Search: Azure DevOps answered 403", partial: true }],
    },
  } as Work;
  const { onFix, onStart } = show(work);
  expect(screen.getByRole("heading", { level: 2, name: "2 builds failed. 1 in progress" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("Couldn’t read builds in Search: Azure DevOps answered 403");
  const [needs, ongoing] = screen.getAllByRole("region").slice(1) as [HTMLElement, HTMLElement];
  expect(
    within(needs)
      .getAllByRole("listitem")
      .map((r) => r.textContent),
  ).toEqual(["Item 9052 #9052✗ Build failedSprint 5125m", "tidy-up shop-api✗ Build failed25m"]);
  expect(within(ongoing).getAllByRole("listitem")).toHaveLength(1);
  const row = screen.getByRole("button", { name: "Item 9052" });
  act(() => row.focus());
  fireEvent.keyDown(row, { key: "s" });
  expect(onFix).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), expect.objectContaining({ id: 9052 }));
  expect(onStart).not.toHaveBeenCalled();
});

it("leaves a failed build to the session that works on its item", () => {
  const work = { ...read([item(9052, 1)]), builds: { failed: [build(7, "feature/9052")], failures: [] } } as Work;
  const session = { id: "s1", name: "x", ring: "working", status: "Working", age: "1m", path: "~/shop" } as const;
  show(work, [{ ...session, item: { organization: "shop", id: 9052 } }]);
  expect(screen.queryByText("✗ Build failed")).toBeNull();
  expect(screen.getByRole("button", { name: "Working" })).toBeTruthy();
});

it("puts an item with an open session under With Claude, and opens the session from it", () => {
  const session = (id: number, more: Partial<SessionEntry> = {}): SessionEntry => ({
    ...{ id: `s${id}`, name: `Item ${id}`, ring: "working", status: "Working", age: "1m", path: "~/shop" },
    item: { organization: "shop", id },
    ...more,
  });
  const { onSession } = show(read([item(1, 1), item(2, 2), item(3, 3)]), [session(2), session(3, { done: true })]);
  const [claude, ongoing] = screen.getAllByRole("region").slice(1) as [HTMLElement, HTMLElement];
  expect(screen.getByRole("heading", { level: 2, name: "1 with Claude, 2 in progress" })).toBeTruthy();
  expect(within(claude).getByRole("heading").textContent).toBe("With Claude, 1");
  expect(within(ongoing).getAllByRole("listitem")).toHaveLength(2);
  fireEvent.click(within(claude).getByRole("button", { name: "Working" }));
  expect(onSession).toHaveBeenCalledWith("s2");
});

it("groups your items by what their state means, by its own name, with its type and sprint", () => {
  show(
    read([
      item(1, 1),
      item(2, 2, { state: "Redo", category: "proposed", sprint: "Payments" }),
      item(3, 3, { state: "Klar för test", category: "resolved", type: "Bug" }),
      item(4, 47),
    ]),
  );
  const groups = screen.getAllByRole("region").slice(1);
  expect(groups.map((g) => [g.getAttribute("aria-labelledby") && within(g).getByRole("heading").textContent])).toEqual([
    ["In progress, 1"],
    ["Next, 1"],
    ["Waiting for others, 1"],
    ["Untouched for over a month, 1"],
  ]);
  expect(within(groups[2] as HTMLElement).getByRole("listitem").textContent).toBe("Item 3 #3Klar för testSprint 513d");
  expect(within(groups[2] as HTMLElement).getByRole("img", { name: "Bug" })).toBeTruthy();
  expect(within(groups[1] as HTMLElement).getByRole("listitem").textContent).toBe("Item 2 #2Redo2d");
  expect(screen.getByRole("heading", { name: "1 in progress, 1 to start next" })).toBeTruthy();
});

it("says so when there is nothing to start", () => {
  expect(headline(groupWork([item(1, 1, { category: "resolved" })], NOW, []), 0)).toBe("Nothing to start right now");
  expect(headline(groupWork([item(1, 1, { category: "proposed" })], NOW, []), 0)).toBe(
    "Nothing in progress, 1 to start next",
  );
});

it("is named by the open item in the breadcrumb and status bar", () => {
  const open = [
    { organization: "shop", id: 8801, title: "Fewer lost orders" },
    { organization: "shop", id: 9012, title: "Retry" },
  ];
  expect(workWords(read([item(1, 1)]), [])).toEqual({ status: "1 open item", crumb: null });
  expect(workWords(read([item(1, 1)]), open)).toEqual({ status: "#9012", crumb: "#9012 Retry" });
  expect(workWords({ state: "signed-out" }, [])).toEqual({ status: "Nothing read yet", crumb: null });
});

it("keeps one row in the Tab order: the one last moved to", () => {
  show(read([item(1, 1), item(2, 2)]));
  const [first, second] = ["Item 1", "Item 2"].map((name) => screen.getByRole("button", { name }));
  expect([first?.tabIndex, second?.tabIndex]).toEqual([0, -1]);
  fireEvent.focus(second as HTMLElement);
  expect([first?.tabIndex, second?.tabIndex]).toEqual([-1, 0]);
});

it("opens an item in place of the list, and Esc goes back to its row", () => {
  show(read([item(1, 1), item(2, 2)]));
  const row = screen.getByRole("button", { name: "Item 2" });
  row.focus();
  fireEvent.click(row);
  expect(screen.getByRole("heading", { name: "Item 2" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Item 1" })).toBeNull();
  fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 2" }));
});

it("goes back from an item's parent to the item, then to the list", async () => {
  const details = ({ id }: WorkItemKey): WorkItemDetails => ({
    ...item(id, 1),
    rev: 1,
    assigned: null,
    createdBy: { name: "Anna" },
    description: null,
    criteria: null,
    steps: null,
    severity: null,
    foundIn: null,
    remaining: null,
    related: {
      parent: { ...item(9, 1, { title: "Fewer lost orders" }), assigned: null, criteria: null },
      children: [],
      beside: [],
    },
    comments: [],
    branches: [],
    pulls: [],
    morePulls: 0,
    attachments: [],
    failed: null,
  });
  show(read([item(1, 1)]), [], async (key) => details(key));
  fireEvent.click(screen.getByRole("button", { name: "Item 1" }));
  fireEvent.click(await screen.findByRole("button", { name: /Fewer lost orders/ }));
  fireEvent.click(screen.getByRole("button", { name: /^#1/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^My work/ }));
  expect(screen.getByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("says each state of its own: reading, nothing yours, no sign-in", () => {
  show({ state: "syncing" });
  expect(screen.getByText("Reading your work from Azure DevOps…")).toBeTruthy();
  cleanup();
  show(read([]));
  expect(screen.getByText("Nothing in Azure DevOps is yours right now.")).toBeTruthy();
  cleanup();
  const { onReadNow, onSignIn } = show({ state: "signed-out" });
  fireEvent.click(screen.getByRole("button", { name: /^Open Settings/ }));
  expect(onSignIn).toHaveBeenCalledExactlyOnceWith();
  press();
  expect(onReadNow).not.toHaveBeenCalled();
});

it("says why nothing could be read, and tries again on its button and key", () => {
  const { onReadNow } = show({
    state: "failed",
    error: "Azure DevOps answered 503.",
    signInRefused: false,
    offline: false,
    next: null,
  });
  expect(screen.getByText(/nothing was read before\. Azure DevOps answered 503\./)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Try again/ }));
  press();
  expect(onReadNow).toHaveBeenCalledTimes(2);
});

it("asks for a new sign-in when Azure DevOps refused this one", () => {
  const { onSignIn } = show({
    state: "failed",
    error: "Azure DevOps refused the sign-in",
    signInRefused: true,
    offline: false,
    next: null,
  });
  expect(screen.queryByRole("button", { name: /^Try again/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Sign in again/ }));
  expect(onSignIn).toHaveBeenCalledExactlyOnceWith();
});

it("keeps the last items under why a later read failed", () => {
  show(read([item(1, 1)], { error: "Azure DevOps answered 503." }));
  expect(screen.getByRole("status").textContent).toContain("Azure DevOps answered with an error (503).");
  expect(screen.getByText("read 1m ago")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Item 1" })).toBeTruthy();
  cleanup();
  show(read([item(1, 1)], { failures: [{ organization: "club", error: "503", partial: false }] }));
  expect(screen.getByRole("status").textContent).toContain("club couldn't be read.");
});
