// @vitest-environment jsdom

import type {
  Discussions,
  FoundItem,
  StandUp,
  Work,
  WorkItemDetails,
  WorkItemKey,
  WorkItemRow,
  WorkTrouble,
} from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { DevOpsView, MyWork } from "../../../src/renderer/devops/DevOpsView.js";
import {
  allSessions,
  groupWork,
  headline,
  sessionFor,
  sessionsOf,
  workWords,
} from "../../../src/renderer/devops/groups.js";
import type { OpenItem } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { DEVOPS_START } from "../../../src/renderer/devops/place.js";
import { Claude } from "../../../src/renderer/devops/with-claude.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";
import type { SearchBridge } from "../../../src/shared/ipc.js";

/** A window at least 2000px wide, or a narrower one. */
const wide = (is: boolean) =>
  vi.stubGlobal("matchMedia", () => ({ matches: is, addEventListener: vi.fn(), removeEventListener: vi.fn() }));

beforeEach(() => wide(false));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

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
  over: Partial<WorkTrouble & Pick<Extract<Work, { state: "synced" }>, "at" | "failures">> = {},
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

const never = () => new Promise<never>(() => {});

/** What the other tabs show and ask for; nothing answers. */
const OTHERS = {
  discussions: { state: "syncing" } as Discussions,
  onSetAside: () => {},
  sprint: {
    onTeam: () => () => {},
    read: never,
    known: never,
    teams: never,
    follow: never,
    onLooks: () => () => {},
    look: never,
  },
  search: { find: never, more: never },
  onWords: () => {},
  claude: { sessions: [], onStart: () => {}, onSession: () => {} },
  onStandUp: never,
  onError: () => {},
};

/** The view as the window shows it, which keeps the open item. */
function View(props: Omit<ComponentProps<typeof DevOpsView>, "open" | "onOpen" | "at" | "onAt">) {
  const [open, setOpen] = useState<readonly OpenItem[]>([]);
  const [at, setAt] = useState(DEVOPS_START);
  return <DevOpsView {...props} open={open} onOpen={setOpen} at={at} onAt={setAt} />;
}

const ITEMS = {
  known: async () => null,
  read: never,
  start: vi.fn(),
  picture: vi.fn(),
  organizations: vi.fn(),
  comment: vi.fn(),
  check: vi.fn(),
  history: vi.fn(),
};

function show(
  work: Work,
  read: (key: WorkItemKey) => Promise<WorkItemDetails> = never,
  find: SearchBridge["find"] = never,
  sessions: readonly SessionEntry[] = [],
  standUp: () => Promise<StandUp> = never,
) {
  const onWords = vi.fn();
  const onReadNow = vi.fn();
  const onSignIn = vi.fn();
  const claude = { sessions, onStart: vi.fn(), onSession: vi.fn() };
  const items = {
    known: async () => null,
    read,
    start: vi.fn(),
    picture: vi.fn(),
    organizations: vi.fn(),
    comment: vi.fn(),
    check: vi.fn(),
    history: vi.fn(),
  };
  render(
    <View
      work={work}
      now={NOW}
      items={items}
      {...OTHERS}
      onStandUp={standUp}
      claude={claude}
      search={{ find, more: never }}
      onWords={onWords}
      onReadNow={onReadNow}
      onSignIn={onSignIn}
    />,
  );
  return { onReadNow, onSignIn, onWords, ...claude };
}

// Outside the view, where the focus is when it has no row.
const press = () => fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });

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
  expect(headline(groupWork([item(1, 1, { category: "resolved" })], NOW, []))).toBe("Nothing to start right now");
  expect(headline(groupWork([item(1, 1, { category: "proposed" })], NOW, []))).toBe(
    "Nothing in progress, 1 to start next",
  );
});

it("is named by the open item in the breadcrumb and status bar", () => {
  const open = [
    { organization: "shop", id: 8801, title: "Fewer lost orders" },
    { organization: "shop", id: 9012, title: "Retry" },
  ];
  expect(workWords(read([item(1, 1)]), [], null)).toEqual({ status: "1 open item", crumb: null });
  expect(workWords(read([item(1, 1)]), open, null)).toEqual({ status: "#9012", crumb: "#9012 Retry" });
  expect(workWords({ state: "signed-out" }, [], null)).toEqual({ status: "Nothing read yet", crumb: null });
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
  show(read([item(1, 1)]), async (key) => details(key));
  fireEvent.click(screen.getByRole("button", { name: "Item 1" }));
  fireEvent.click(await screen.findByRole("button", { name: /Fewer lost orders/ }));
  fireEvent.click(screen.getByRole("button", { name: /^#1/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^My work/ }));
  expect(screen.getByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("shows the item last moved to beside the list in a wide window, and opens it from there", async () => {
  wide(true);
  const asked: number[] = [];
  show(read([item(1, 1), item(2, 2), item(3, 3)]), (key) => {
    asked.push(key.id);
    return new Promise(() => {});
  });
  expect(screen.getByRole("region", { name: "#1" })).toBeTruthy();
  // Moving on through the rows reads only the one it stops at.
  fireEvent.focus(screen.getByRole("button", { name: "Item 2" }));
  fireEvent.focus(screen.getByRole("button", { name: "Item 3" }));
  await vi.waitFor(() => expect(asked).toEqual([3]));
  fireEvent.click(within(screen.getByRole("region", { name: "#3" })).getByRole("button", { name: /^Open/ }));
  expect(screen.queryByRole("button", { name: "Item 1" })).toBeNull();
  expect(screen.getByRole("button", { name: /^My work/ })).toBeTruthy();
});

/** The view in a wide window, what it asked to read, and a way to show it a later read of the list. */
function showBeside(work: Work) {
  wide(true);
  const asked: number[] = [];
  const items = {
    known: async () => null,
    read: (key: WorkItemKey) => {
      asked.push(key.id);
      return new Promise<WorkItemDetails>(() => {});
    },
    start: vi.fn(),
    picture: vi.fn(),
    organizations: vi.fn(),
    comment: vi.fn(),
    check: vi.fn(),
    history: vi.fn(),
  };
  const view = (now: Work) => (
    <View work={now} now={NOW} items={items} {...OTHERS} onReadNow={vi.fn()} onSignIn={vi.fn()} />
  );
  const { rerender } = render(view(work));
  return { asked, later: (now: Work) => rerender(view(now)) };
}

it("reads the item beside the list again when the list was read again", async () => {
  const { asked, later } = showBeside(read([item(1, 1)]));
  await vi.waitFor(() => expect(asked).toEqual([1]));
  later(read([item(1, 0, { state: "In review" })], { at: new Date(NOW).toISOString() }));
  await vi.waitFor(() => expect(asked).toEqual([1, 1]));
});

it("keeps the item beside the list when another one comes first", () => {
  const { later } = showBeside(read([item(1, 1), item(2, 2)]));
  later(read([item(2, 0), item(1, 1)]));
  expect(screen.getByRole("region", { name: "#1" })).toBeTruthy();
});

it("leaves the keys with the list when the item beside it is clicked", () => {
  showBeside(read([item(1, 1), item(2, 2)]));
  act(() => screen.getByRole("button", { name: "Item 2" }).focus());
  const beside = within(screen.getByRole("region", { name: "#2" }));
  // A press moves focus to the nearest element around it that takes it, and may end anywhere, as when text is marked.
  for (const [pressed, ended] of [
    [beside.getByText("Reading #2…"), document.body],
    [beside.getByRole("button", { name: /Open/ }), beside.getByRole("button", { name: /Open/ })],
  ] as const) {
    fireEvent.mouseDown(pressed);
    act(() => pressed.closest<HTMLElement>("button, [tabindex]")?.focus());
    fireEvent.mouseUp(ended);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 2" }));
  }
});

it("says each state of its own: reading, nothing yours, no sign-in", () => {
  show({ state: "syncing" });
  expect(screen.getByText("Reading your work items from Azure DevOps…")).toBeTruthy();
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

it("leaves Tab to the page while signed out, with My work's tab picked", () => {
  show({ state: "signed-out" });
  expect(fireEvent.keyDown(document.body, { key: "Tab" })).toBe(true);
  expect(screen.getByRole("tab", { name: "My work" }).getAttribute("aria-selected")).toBe("true");
});

it("finds in All items, and comes back from an item to the same words and row", async () => {
  const team = { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Checkout" };
  const one = (id: number): FoundItem => ({
    ...{ organization: "shop", project: "Payments", id, type: "Bug", title: `Refund ${id}`, state: "New" },
    ...{ category: "proposed", sprint: "Payments", parent: null, assigned: null, url: "https://dev.azure.com/x" },
    ...{ created: new Date(NOW).toISOString(), changed: new Date(NOW).toISOString() },
  });
  const find = vi.fn(async () => ({ team, total: 2, old: null, items: [one(1), one(2)], rest: [] }));
  const { onWords, onReadNow } = show(read([]), never, find);
  expect(find).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "All items" }));
  const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Find by words or number" });
  fireEvent.change(field, { target: { value: "refund" } });
  await screen.findByRole("heading", { name: "2 items with “refund”" });
  // The window hears about it in an effect, which comes after the heading shows.
  await waitFor(() =>
    expect(onWords).toHaveBeenLastCalledWith({ crumb: "All items", status: "2 items with “refund”" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Refund 2" }));
  const asked = find.mock.calls.length;
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Find by words or number" }).value).toBe("refund");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Refund 2" }));
  expect(find).toHaveBeenCalledTimes(asked);
  await act(async () => void press());
  expect(find).toHaveBeenCalledTimes(asked + 1);
  expect(onReadNow).not.toHaveBeenCalled();
  // What was found stays when a new read fails, and says why.
  find.mockRejectedValueOnce(new Error("Azure DevOps answered 503."));
  await act(async () => void press());
  expect(screen.getByText("Azure DevOps answered with an error (503).")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Refund 2" })).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: /Try again/ })));
  expect(screen.queryByText(/answered with an error/)).toBeNull();
});

it("starts a session from the row with the focus on S, in each tab", async () => {
  const team = { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Checkout" };
  const found: FoundItem = {
    ...{ organization: "shop", project: "Payments", id: 7, type: "Bug", title: "Refund 7", state: "New" },
    ...{ category: "proposed", sprint: "Payments", parent: null, assigned: null, url: "https://dev.azure.com/x" },
    ...{ created: new Date(NOW).toISOString(), changed: new Date(NOW).toISOString() },
  };
  const find = async () => ({ team, total: 1, old: null, items: [found], rest: [] });
  const { onStart } = show(read([item(1, 1), item(2, 2)]), never, find);
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 2" }), { key: "s" });
  expect(onStart).toHaveBeenLastCalledWith({ organization: "shop", id: 2 });
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 1" }), { key: "s", ctrlKey: true });
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 1" }), { key: "s", repeat: true });
  expect(onStart).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("tab", { name: "All items" }));
  fireEvent.keyDown(await screen.findByRole("button", { name: "Refund 7" }), { key: "s" });
  expect(onStart).toHaveBeenLastCalledWith({ organization: "shop", id: 7 });
});

const session = (id: string, over: Partial<SessionEntry> = {}): SessionEntry => ({
  ...{ id, name: "Stop retries", ring: "working", status: "Working", age: "2m", path: "~/shop" },
  ...{ item: { organization: "shop", id: 2 } },
  ...over,
});

it("lists items with an open session first, by what the session does, which opens it", () => {
  const open = [
    session("a", { done: true }),
    session("b", { stopped: true }),
    session("c", { item: { organization: "other", id: 1 } }),
    session("d"),
  ];
  const { onStart, onSession } = show(read([item(1, 1), item(2, 2)]), never, never, allSessions(open));
  expect(screen.getByRole("heading", { name: "1 with Claude, 1 in progress" })).toBeTruthy();
  const [first] = screen.getAllByRole("region").slice(1);
  expect(within(first as HTMLElement).getByRole("heading").textContent).toBe("With Claude, 1");
  expect(within(first as HTMLElement).getByRole("button", { name: "Item 2" })).toBeTruthy();
  fireEvent.click(within(first as HTMLElement).getByRole("button", { name: "Working in “Stop retries”" }));
  expect(onSession).toHaveBeenCalledExactlyOnceWith("d");
  // S goes there too, instead of starting another.
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 2" }), { key: "s" });
  expect(onSession).toHaveBeenCalledTimes(2);
  expect(onStart).not.toHaveBeenCalled();
});

it("counts a session that is starting, and a plan's earlier phase, as open", () => {
  const phase = session("a", { item: { organization: "shop", id: 1 } });
  const open = allSessions([session("b", { stopped: true, starting: true, earlierPhases: [phase] })]);
  expect(sessionFor({ organization: "shop", id: 1 }, open)?.id).toBe("a");
  expect(sessionFor({ organization: "shop", id: 2 }, open)?.id).toBe("b");
});

it("goes to the newest of a plan's earlier phases that is still open", () => {
  const phases = [session("2"), session("1")];
  const all = allSessions([session("3", { done: true, earlierPhases: phases })]);
  expect(sessionsOf({ organization: "shop", id: 2 }, all).map((s) => s.id)).toEqual(["3", "2", "1"]);
  expect(sessionFor({ organization: "shop", id: 2 }, all)?.id).toBe("2");
});

it("keeps the focus on a row that moves to another group as its session starts", () => {
  const view = (sessions: readonly SessionEntry[]) => (
    <Claude value={{ sessions, onStart: vi.fn(), onSession: vi.fn() }}>
      <MyWork
        mine={[item(1, 1), item(2, 2)]}
        readAt=""
        items={ITEMS}
        now={NOW}
        picked="shop/2"
        onPick={vi.fn()}
        onOpen={vi.fn()}
      />
    </Claude>
  );
  const { rerender } = render(view([]));
  screen.getByRole("button", { name: "Item 2" }).focus();
  rerender(view([session("a")]));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 2" }));
});

it("writes your stand-up on U, and copies it as you edited it", async () => {
  const copied = vi.fn(async (_: string) => {});
  vi.stubGlobal("navigator", { userAgent: "", clipboard: { writeText: copied } });
  const friday = new Date(2026, 11, 18, 9);
  vi.useFakeTimers({ now: new Date(2026, 11, 21, 10), toFake: ["Date"] });
  const text = { did: "Finished the retry worker.", next: "The email.", inTheWay: "Nothing." };
  const write = vi.fn(async () => ({ since: friday.toISOString(), text, gaps: [] }));
  show(read([item(1, 1)]), undefined, undefined, undefined, write);
  fireEvent.keyDown(document.body, { key: "u" });
  const sheet = await screen.findByRole("dialog", { name: "Stand-up" });
  expect(await within(sheet).findByText("Finished the retry worker.")).toBeTruthy();
  expect(within(sheet).getByRole("heading", { name: "Stand-up, Monday 21 December" })).toBeTruthy();
  expect(write).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(sheet, { key: "e" });
  expect(document.activeElement).toBe(within(sheet).getByLabelText("Since Friday"));
  const today = within(sheet).getByLabelText("Today");
  // A letter in a field is text, not a key of the sheet.
  fireEvent.keyDown(today, { key: "c" });
  expect(copied).not.toHaveBeenCalled();
  fireEvent.change(today, { target: { value: "The email, then the build." } });
  // Esc leaves the field and keeps what you typed.
  fireEvent.keyDown(today, { key: "Escape" });
  expect(within(sheet).queryByLabelText("Today")).toBeNull();
  expect(within(sheet).getByText("The email, then the build.")).toBeTruthy();
  fireEvent.keyDown(sheet, { key: "e" });
  fireEvent.keyDown(within(sheet).getByLabelText("Today"), { key: "Enter", ctrlKey: true });
  fireEvent.keyDown(sheet, { key: "c" });
  expect(copied).toHaveBeenCalledWith(
    "Since Friday\nFinished the retry worker.\n\nToday\nThe email, then the build.\n\nIn the way\nNothing.",
  );
  expect(await within(sheet).findByText(/^Copied/)).toBeTruthy();
});

it("says that there is nothing for a stand-up, and why one couldn't be written, with another try", async () => {
  const nothing = {
    since: "2026-12-21T09:00:00Z",
    text: null,
    gaps: ["Your pull requests are left out: they aren't read yet."],
  };
  const write = vi.fn(() => Promise.reject<StandUp>(new Error("Azure DevOps didn't answer")));
  show(read([]), undefined, undefined, undefined, write);
  fireEvent.click(screen.getByRole("button", { name: /^Stand-up/ }));
  expect((await screen.findByRole("alert")).textContent).toContain("Azure DevOps didn't answer");
  write.mockResolvedValue(nothing);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText(/^Nothing of yours changed since/)).toBeTruthy();
  expect(screen.getByText(/^Your pull requests are left out/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Copy/ })).toBeNull();
});
