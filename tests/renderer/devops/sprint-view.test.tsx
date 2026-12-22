// @vitest-environment jsdom

import type {
  Sprint,
  SprintItem,
  SprintRead,
  SprintWork,
  Team,
  TeamChoices,
  Work,
} from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import type { OpenItem } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { DEVOPS_START } from "../../../src/renderer/devops/place.js";

afterEach(cleanup);
// jsdom has none, and an opened menu scrolls to its first item.
Element.prototype.scrollIntoView = () => {};

const NOW = new Date(2027, 0, 19, 12).getTime();
const TEAM = { organization: "shop", projectId: "p1", project: "shop", id: "t1", name: "Payments" };
const OTHER = { ...TEAM, id: "t2", name: "Checkout" };

const work = (id: number, daysAgo: number, over: Partial<SprintWork> = {}): SprintWork => ({
  id,
  type: "User Story",
  title: `Item ${id}`,
  state: "Doing",
  category: "inProgress",
  assigned: null,
  changed: new Date(2027, 0, 19 - daysAgo, 9).toISOString(),
  blocked: false,
  url: `https://dev.azure.com/shop/_workitems/edit/${id}`,
  ...over,
});
const item = (id: number, daysAgo: number, over: Partial<SprintItem> = {}): SprintItem => ({
  ...work(id, daysAgo),
  tasks: [],
  ...over,
});
const finished = { state: "Shipped", category: "finished" } as const;
const ITEMS = [
  item(1, 7, { tasks: [work(11, 6, { title: "Alert rule" }), work(12, 9, finished)] }),
  item(2, 0, { assigned: { name: "Sam Nord", me: true } }),
  item(3, 8, finished),
];
const sprint = (over: Partial<Sprint> = {}): Sprint => ({
  id: "s51",
  name: "Sprint 51",
  start: "2027-01-11",
  finish: "2027-01-22",
  days: { gone: 6, all: 10 },
  stillBefore: "2027-01-14",
  items: ITEMS,
  ...over,
});

const SYNCED: Work = {
  state: "synced",
  at: new Date(NOW).toISOString(),
  items: [],
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
};

/** The view as the window shows it, which keeps the open item. */
function View(props: Omit<ComponentProps<typeof DevOpsView>, "open" | "onOpen" | "at" | "onAt">) {
  const [open, setOpen] = useState<readonly OpenItem[]>([]);
  const [at, setAt] = useState(DEVOPS_START);
  // As when another of the window's views shows.
  if (props.work.state === "failed") return null;
  return <DevOpsView {...props} open={open} onOpen={setOpen} at={at} onAt={setAt} />;
}

/** DevOps with its Sprint tab open. `answers` are what Azure DevOps says to each read, the last one from then on. */
async function show(...answers: (SprintRead | Error)[]) {
  const first = answers[0];
  let push: (team: Team | null) => void = () => {};
  const teams = vi.fn(
    async (): Promise<TeamChoices> => ({
      teams: [
        { ...TEAM, yours: { sprint: "Sprint 51", people: 6 } },
        { ...OTHER, yours: { sprint: null, people: 5 } },
        { ...TEAM, id: "t3", name: "Not mine", yours: null },
      ],
      failures: [],
    }),
  );
  const read = vi.fn(async () => {
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer instanceof Error) throw answer;
    return answer as SprintRead;
  });
  const calls = {
    onTeam: (fn: (team: Team | null) => void) => {
      push = fn;
      fn(first && "team" in first ? first.team : TEAM);
      return () => {};
    },
    read,
    teams,
    follow: vi.fn(async (team: Team) => push(team)),
  };
  const words = { onSprint: vi.fn(), onError: vi.fn(), onSignIn: vi.fn() };
  const items = {
    known: async () => null,
    read: () => new Promise<never>(() => {}),
    start: vi.fn(),
    picture: vi.fn(),
    organizations: vi.fn(),
  };
  const view = (work: Work) => (
    <View
      work={work}
      now={NOW}
      items={items}
      search={{ find: vi.fn(), more: vi.fn() }}
      sprint={calls}
      onReadNow={vi.fn()}
      {...words}
    />
  );
  const { rerender } = render(view(SYNCED));
  expect(read).not.toHaveBeenCalled();
  // From the page itself, where the focus is while My work has no row.
  fireEvent.keyDown(document.body, { key: "Tab" });
  await waitFor(() => expect(screen.queryByText("Reading the sprint from Azure DevOps…")).toBeNull());
  // The keys and the words the window shows hear about the sprint in effects, which come after it shows.
  await act(async () => {});
  return {
    ...calls,
    ...words,
    push: (team: Team) => act(async () => push(team)),
    work: (w: Work) => rerender(view(w)),
  };
}
const groups = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
const row = (name: string) => screen.getByRole("button", { name }).closest("li") as HTMLElement;

it("shows what stands still, what moves and, on one line, what is done", async () => {
  const { onSprint } = await show({ team: TEAM, sprint: sprint() });
  expect(groups()).toEqual(["One item hasn’t moved for six days", "Standing still, 1", "Moving, 1"]);
  // The item's task moved after it did.
  expect(row("Item 1").textContent).toContain("Nothing moved for 6 days");
  expect(row("Item 1").textContent).toContain("1 of 26d ago");
  // Without tasks, its state by the team's own word.
  expect(row("Item 2").textContent).toContain("Doing");
  expect(screen.getByText("6 of 10")).toBeTruthy();
  expect(onSprint).toHaveBeenLastCalledWith({ crumb: "Sprint 51", status: "Sprint 51, 1 of 3 items done" });

  fireEvent.click(screen.getByRole("button", { name: "1 done" }));
  expect(groups()).toContain("Done, 1");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 3" }));
});

it("opens an item's tasks under it with L, and closes them with H from a task too", async () => {
  await show({ team: TEAM, sprint: sprint() });
  const title = screen.getByRole("button", { name: "Item 1" });
  await waitFor(() => expect(document.activeElement).toBe(title));
  fireEvent.keyDown(title, { key: "l" });
  const doing = screen.getByRole("region", { name: "Doing" });
  expect(within(doing).getByRole("button", { name: "Alert rule" })).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Done" })).getByText("#12")).toBeTruthy();
  // No task is resolved, so there is no column for it.
  expect(screen.queryByRole("region", { name: "Resolved" })).toBeNull();
  fireEvent.keyDown(within(doing).getByRole("button", { name: "Alert rule" }), { key: "h" });
  expect(screen.queryByRole("region", { name: "Doing" })).toBeNull();
  expect(document.activeElement).toBe(title);
});

it("opens a task's page, and comes back to the sprint as it was with Esc", async () => {
  const { read } = await show({ team: TEAM, sprint: sprint() });
  const title = screen.getByRole("button", { name: "Item 1" });
  await waitFor(() => expect(document.activeElement).toBe(title));
  fireEvent.keyDown(title, { key: "l" });
  // J went on to another row before the task was clicked.
  fireEvent.focus(screen.getByRole("button", { name: "Item 2" }));
  fireEvent.click(screen.getByRole("button", { name: "Alert rule" }));
  expect(screen.queryByRole("heading", { name: "Payments" })).toBeNull();
  expect(screen.getByRole("button", { name: /Sprint 51/ })).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  expect(screen.getByRole("region", { name: "Doing" })).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 1" }));
  expect(read).toHaveBeenCalledTimes(1);
});

it("says blocked over standing still, for a task of the item too", async () => {
  await show({ team: TEAM, sprint: sprint({ items: [item(1, 6, { tasks: [work(11, 6, { blocked: true })] })] }) });
  expect(row("Item 1").textContent).toContain("✗ Blocked");
  expect(row("Item 1").textContent).not.toContain("Nothing moved");
});

it("shows only yours when asked, and says when nothing is", async () => {
  await show({ team: TEAM, sprint: sprint() });
  fireEvent.click(screen.getByRole("radio", { name: "Mine" }));
  expect(groups()).toEqual(["Everything of yours moves", "Moving, 1"]);
  cleanup();
  await show({ team: TEAM, sprint: sprint({ items: [item(1, 0)] }) });
  fireEvent.click(screen.getByRole("radio", { name: "Mine" }));
  fireEvent.click(screen.getByRole("button", { name: "Show everyone’s" }));
  expect(screen.getByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("says when a sprint has no items, a team no sprints, and that no team is picked", async () => {
  await show({ team: TEAM, sprint: sprint({ items: [] }) });
  expect(screen.getByText("Sprint 51 has no items yet.")).toBeTruthy();
  cleanup();
  await show({ team: TEAM, sprint: null });
  expect(screen.getByText(/Payments doesn't work in sprints/)).toBeTruthy();
  cleanup();
  const { onSignIn, onSprint, push } = await show({ team: null, sprint: null }, { team: TEAM, sprint: sprint() });
  expect(onSprint).toHaveBeenLastCalledWith({ crumb: "Sprint", status: "No team followed" });
  fireEvent.click(screen.getByRole("button", { name: /Open Settings/ }));
  // With no argument: main can't take the click's event.
  expect(onSignIn).toHaveBeenCalledWith();
  // The team is picked in the Settings window.
  await push(TEAM);
  expect(await screen.findByRole("heading", { name: "Payments" })).toBeTruthy();
});

it("follows another of your teams from the header", async () => {
  const { follow, read } = await show({ team: TEAM, sprint: sprint() }, { team: OTHER, sprint: null });
  fireEvent.click(screen.getByRole("button", { name: "Team: shop / Payments" }));
  const menu = await screen.findByRole("menu", { hidden: true });
  fireEvent.click(await within(menu).findByRole("menuitem", { name: /^shop \/ Checkout/, hidden: true }));
  expect(within(menu).queryByText("shop / Not mine")).toBeNull();
  expect(follow).toHaveBeenCalledWith(OTHER);
  expect(await screen.findByRole("heading", { name: "Checkout" })).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);
});

it("shows no team's sprint as another's while the new one can't be read", async () => {
  const { follow } = await show({ team: TEAM, sprint: sprint() }, new Error("Azure DevOps answered 503."));
  await act(() => follow(OTHER));
  expect(await screen.findByText(/Couldn't read the sprint/)).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Checkout" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Item 1" })).toBeNull();
});

it("says in the menu which organization's teams couldn't be read, and asks again the next time", async () => {
  const { teams, onSignIn } = await show({ team: TEAM, sprint: sprint() });
  teams.mockResolvedValueOnce({ teams: [], failures: [{ organization: "club", error: "It answered 503." }] });
  const button = screen.getByRole("button", { name: "Team: shop / Payments" });
  fireEvent.click(button);
  expect(await screen.findByText("Couldn't read the teams in club. It answered 503.")).toBeTruthy();
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByRole("menuitem", { name: /^shop \/ Checkout/, hidden: true });
  fireEvent.click(screen.getByRole("menuitem", { name: "Another team…", hidden: true }));
  expect(onSignIn).toHaveBeenCalledWith();
});

it("offers a new sign-in when Azure DevOps refuses this one, and reads the sprint again after it", async () => {
  const { onSignIn, work } = await show(
    { refused: "Azure DevOps refused the sign-in" },
    { team: TEAM, sprint: sprint() },
  );
  fireEvent.click(screen.getByRole("button", { name: /Sign in again/ }));
  expect(onSignIn).toHaveBeenCalledWith();
  work({ state: "syncing" });
  expect(screen.queryByText(/refused the sign-in/)).toBeNull();
  work(SYNCED);
  expect(await screen.findByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("reads the refused sprint again after a new token for the same person", async () => {
  const { read, work } = await show({ refused: "Azure DevOps refused the sign-in" }, { team: TEAM, sprint: sprint() });
  work({ ...SYNCED, error: "Azure DevOps refused the sign-in", signInRefused: true });
  expect(read).toHaveBeenCalledTimes(1);
  work({ ...SYNCED });
  expect(await screen.findByRole("button", { name: "Item 1" })).toBeTruthy();
  work({ ...SYNCED });
  expect(read).toHaveBeenCalledTimes(2);
});

it("keeps the sprint read before when a new read fails, and says why", async () => {
  await show(
    { team: TEAM, sprint: sprint() },
    new Error("Error invoking remote method 'sprint:read': Error: Azure DevOps answered 503."),
    {
      team: TEAM,
      sprint: sprint(),
    },
  );
  fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });
  const band = await screen.findByRole("status");
  expect(band.textContent).toContain("Azure DevOps answered with an error (503). This is what was read");
  expect(screen.getByRole("button", { name: "Item 1" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
});

it("says why when the first read fails", async () => {
  await show(new Error("Azure DevOps answered 503."));
  expect(screen.getByText("Couldn't read the sprint. Azure DevOps answered 503.")).toBeTruthy();
});

it("puts the focus on the first row once Try again brought it", async () => {
  await show(new Error("Azure DevOps answered 503."), { team: TEAM, sprint: sprint() });
  const again = screen.getByRole("button", { name: /Try again/ });
  again.focus();
  fireEvent.click(again);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 1" })));
});

it("is as it was after another of the window's views", async () => {
  const { work } = await show({ team: TEAM, sprint: sprint() });
  fireEvent.click(screen.getByRole("radio", { name: "Mine" }));
  fireEvent.click(screen.getByRole("button", { name: "Item 2" }));
  work({ state: "failed", error: "", signInRefused: false, offline: false, next: null });
  work(SYNCED);
  fireEvent.click(await screen.findByRole("button", { name: /Sprint/ }));
  expect(await screen.findByRole("button", { name: "Item 2" })).toBeTruthy();
  expect(groups()).toEqual(["Everything of yours moves", "Moving, 1"]);
});

it("starts another team's sprint from its start, also when the teams share it", async () => {
  const { follow } = await show({ team: TEAM, sprint: sprint() }, { team: OTHER, sprint: sprint() });
  fireEvent.click(screen.getByRole("radio", { name: "Mine" }));
  await act(() => follow(OTHER));
  expect(await screen.findByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("opens a task from the picture of who has it", async () => {
  const items = [
    item(1, 0, { tasks: [work(11, 0, { title: "Alert rule", assigned: { name: "Sam Nord", me: true } })] }),
  ];
  await show({ team: TEAM, sprint: sprint({ items }) });
  fireEvent.click(screen.getByRole("button", { name: "Open Item 1 here" }));
  fireEvent.click(within(screen.getByRole("region", { name: "Doing" })).getByTitle("Sam Nord"));
  expect(screen.queryByRole("heading", { name: "Payments" })).toBeNull();
});
