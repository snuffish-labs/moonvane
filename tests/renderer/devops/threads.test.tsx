// @vitest-environment jsdom

import type { Discussion, Discussions, ItemComment, Work, WorkTrouble } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import { type DevOpsTab, workWords } from "../../../src/renderer/devops/groups.js";
import type { OpenItem } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { dayOf } from "../../../src/renderer/devops/threads/words.js";

afterEach(cleanup);

const NOW = Date.parse("2026-12-22T12:00:00Z");
const HOUR = 60 * 60_000;
const anna = { name: "Anna L." };
const you = { name: "Sam N.", you: true as const };

const said = (id: number, author: ItemComment["author"], text: string, hours: number): ItemComment => ({
  id,
  author,
  text: { format: "markdown", text },
  created: new Date(NOW - hours * HOUR).toISOString(),
  edited: false,
});

const discussion = (id: number, waits: Discussion["waits"], comments: ItemComment[]): Discussion => {
  const last = comments.at(-1) as ItemComment;
  return {
    organization: "shop",
    project: "Payments",
    id,
    type: "Task",
    title: `Item ${id}`,
    comments,
    waits,
    with: anna,
    comment: { id: last.id, author: last.author, text: last.text.text, created: last.created },
    url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
  };
};

const ALL = [
  discussion(1, "you", [said(1, you, "Done", 30), said(2, anna, "In which language?", 2)]),
  discussion(2, "nobody", [said(1, anna, "Shipped", 3)]),
  discussion(3, "others", [said(1, you, "Has legal answered?", 26)]),
  discussion(4, "you", [said(1, anna, "FYI @Sam", 50)]),
];

const read = (
  items: Discussion[],
  over: Partial<WorkTrouble & Pick<Discussions & { state: "synced" }, "failures">> = {},
) =>
  ({
    state: "synced",
    at: new Date(NOW).toISOString(),
    items,
    failures: [],
    error: null,
    signInRefused: false,
    offline: false,
    next: null,
    ...over,
  }) as Discussions;

const none: Work = {
  state: "synced",
  at: new Date(NOW).toISOString(),
  items: [],
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
};

function View({ discussions, onReadNow }: { discussions: Discussions; onReadNow: () => void }) {
  const [open, setOpen] = useState<readonly OpenItem[]>([]);
  const [tab, setTab] = useState<DevOpsTab>("mine");
  const items = { known: async () => null, read: () => new Promise<never>(() => {}), picture: vi.fn() };
  return (
    <DevOpsView
      {...{ discussions, open, tab, items, onReadNow }}
      work={none}
      now={NOW}
      onOpen={setOpen}
      onTab={setTab}
      onSignIn={vi.fn()}
    />
  );
}

/** The view on its Threads tab, stepped to with ⇥. */
function show(discussions: Discussions) {
  const onReadNow = vi.fn();
  render(<View discussions={discussions} onReadNow={onReadNow} />);
  fireEvent.keyDown(screen.getByRole("region", { name: "DevOps" }), { key: "Tab" });
  return { onReadNow };
}

const row = (name: string) => screen.getByRole("button", { name });
const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });

it("lists the discussions by who they wait for, with the quiet ones folded, and counts yours on the tab", () => {
  show(read(ALL));
  expect(screen.getByRole("tab", { name: "Threads, 2" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
    "Waits for you, 2",
    "You wait for others, 1",
  ]);
  expect(row("Item 3").closest("li")?.textContent).toBe("ALItem 31dYou: Has legal answered?#3, 1 message");
  expect(screen.queryByRole("button", { name: "Item 2" })).toBeNull();
  fireEvent.click(row("1 quietNobody waits for anybody"));
  expect(row("Item 2")).toBeTruthy();
});

it("shows the row you move to beside the list, with the comment that waits for you standing out", () => {
  show(read(ALL));
  expect(document.activeElement).toBe(row("Item 1"));
  const pane = screen.getByRole("region", { name: "Item 1" });
  expect(within(pane).getByText("#1, Anna L. asks you")).toBeTruthy();
  const comments = within(pane).getAllByRole("listitem");
  expect(comments.map((c) => c.textContent)).toEqual(["SNYouMon 21Done", "Anna L. asks you2h agoIn which language?"]);
  fireEvent.focus(row("Item 3"));
  expect(screen.getByText("#3, you asked Anna L.")).toBeTruthy();
});

it("goes with N to the next that waits for you, and round", () => {
  show(read(ALL));
  press("n");
  expect(document.activeElement).toBe(row("Item 4"));
  expect(screen.getByText("#4, Anna L. mentioned you")).toBeTruthy();
  press("n");
  expect(document.activeElement).toBe(row("Item 1"));
});

it("keeps the picked discussion and the focus when a read moves it to another group", () => {
  const { rerender } = render(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads, 2" }));
  expect(document.activeElement).toBe(row("Item 1"));
  press("n");
  const quiet = { ...(ALL[3] as Discussion), waits: "nobody" as const };
  rerender(<View discussions={read([...ALL.slice(0, 3), quiet])} onReadNow={vi.fn()} />);
  expect(screen.getByRole("region", { name: "Item 4" })).toBeTruthy();
  expect(document.activeElement).toBe(row("Item 4"));
});

it("opens the item with ↵ and comes back to its row; a click only picks it", () => {
  show(read(ALL));
  fireEvent.click(row("Item 4"), { detail: 1 });
  expect(screen.getByText("#4, Anna L. mentioned you")).toBeTruthy();
  row("Item 4").focus();
  fireEvent.click(row("Item 4"), { detail: 0 });
  expect(row("ThreadsEsc")).toBeTruthy();
  press("Escape");
  expect(document.activeElement).toBe(row("Item 4"));
});

it("says why the mentions are missing over what could be read, and tries again", () => {
  const error = "Azure DevOps didn't say who mentioned you: 503";
  const { onReadNow } = show(read(ALL.slice(1), { failures: [{ organization: "shop", error, partial: true }] }));
  expect(screen.getByRole("alert").textContent).toContain(`Left out some discussions in shop. ${error}`);
  fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  expect(onReadNow).toHaveBeenCalled();
});

it("takes the focus itself while it has no row, and gives it to the first row that comes", () => {
  const { rerender } = render(<View discussions={{ state: "syncing" }} onReadNow={vi.fn()} />);
  const view = screen.getByRole("region", { name: "DevOps" });
  expect(view.hasAttribute("data-view-focus")).toBe(true);
  view.focus();
  press("Tab");
  expect(document.activeElement).toBe(view);
  rerender(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  expect(document.activeElement).toBe(row("Item 1"));
});

it("says so when no discussion concerns you", () => {
  show(read([]));
  expect(screen.getByText("No discussion mentions you, and none is on your items.")).toBeTruthy();
  press("Tab");
  expect(screen.getByRole("tab", { name: "My work, 0" }).getAttribute("aria-selected")).toBe("true");
});

it("says in the status bar how many wait for you", () => {
  const status = (d: Discussions) => workWords(none, [], "threads", d);
  expect(status(read(ALL))).toEqual({ status: "2 wait for you", crumb: "Threads" });
  expect(status(read(ALL.slice(0, 1))).status).toBe("1 waits for you");
  expect(status(read([])).status).toBe("Nothing waits for you");
  expect(status({ state: "syncing" }).status).toBe("Nothing read yet");
});

it("dates a comment by its weekday while it is recent", () => {
  expect(dayOf("2026-12-16T12:00:00Z", NOW)).toBe("Wed 16");
  expect(dayOf("2026-11-04T12:00:00Z", NOW)).toBe("4 Nov");
  expect(dayOf("2025-11-04T12:00:00Z", NOW)).toBe("4 Nov 2025");
});
