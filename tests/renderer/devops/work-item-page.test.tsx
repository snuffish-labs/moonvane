// @vitest-environment jsdom
import type { NearItem, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkItemPage } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { Claude } from "../../../src/renderer/devops/with-claude.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";

afterEach(cleanup);

const KEY = { organization: "shop", id: 9012 };
const NOW = Date.parse("2026-12-22T12:00:00Z");
const html = (text: string) => ({ format: "html" as const, text });

const near = (id: number, title: string, category: NearItem["category"]): NearItem => ({
  organization: "shop",
  id,
  type: "Task",
  title,
  state: category === "finished" ? "Done" : "Doing",
  category,
  assigned: null,
});

const thin: WorkItemDetails = {
  ...near(9012, "Search is slow", "proposed"),
  type: "User Story",
  state: "New",
  project: "Payments",
  rev: 3,
  sprint: "Payments",
  createdBy: { name: "Anna L." },
  description: null,
  criteria: null,
  steps: null,
  severity: null,
  foundIn: null,
  remaining: null,
  related: { parent: null, children: [], beside: [] },
  comments: [],
  branches: [],
  pulls: [],
  morePulls: 0,
  failed: null,
  attachments: [],
  url: "https://dev.azure.com/shop/Payments/_workitems/edit/9012",
};

const full: WorkItemDetails = {
  ...thin,
  sprint: "Payments\\2026\\Sprint 51",
  assigned: { name: "Sam", you: true },
  description: html("Try the card again."),
  criteria: html("<ul><li>Never charged twice</li><li>One email</li></ul>"),
  remaining: 8,
  related: {
    parent: { ...near(8801, "Fewer lost orders", "inProgress"), criteria: null },
    children: [near(9107, "Add the queue", "finished"), near(9106, "Stop on cancel", "inProgress")],
    beside: [],
  },
  comments: [
    { id: 1, author: { name: "Jonas B." }, text: html("A setting?"), created: "2026-12-22T10:00:00Z", edited: false },
    { id: 2, author: { name: "Sam", you: true }, text: html("Yes."), created: "2026-12-22T11:00:00Z", edited: true },
  ],
  branches: ["feature/9012-retry"],
  pulls: [
    {
      id: 1493,
      repositoryId: "r1",
      title: "Retry cards",
      status: "active",
      head: "c1",
      approvals: 1,
      reviewers: 2,
      url: "https://dev.azure.com/p/1493",
    },
    { id: 1500, error: "answered 404" },
  ],
  morePulls: 3,
  attachments: [{ name: "codes.xlsx", size: 48_000, url: "https://dev.azure.com/a" }],
};

/** The day before, so the page says the date too. */
const READ = new Date(NOW - 24 * 3_600_000).toISOString();
const session = (id: string, name: string, over: Partial<SessionEntry> = {}): SessionEntry => ({
  ...{ id, name, ring: "working", status: "Working", age: "12m", path: "~/shop", item: KEY },
  ...over,
});

function show(
  read: () => Promise<WorkItemDetails>,
  known: WorkItemDetails | null = null,
  sessions: SessionEntry[] = [],
) {
  const claude = { sessions, onStart: vi.fn(), onSession: vi.fn() };
  const onBack = vi.fn();
  const onOpen = vi.fn();
  const items = {
    known: async () => known && { at: READ, item: known },
    read,
    start: vi.fn(),
    organizations: vi.fn(),
    comment: vi.fn(),
    picture: () => Promise.reject(new Error("none")),
  };
  render(
    <Claude value={claude}>
      <WorkItemPage
        item={{ ...KEY, title: "Search is slow" }}
        from="My work"
        items={items}
        now={NOW}
        onBack={onBack}
        onOpen={onOpen}
      />
    </Claude>,
  );
  return { onBack, onOpen, ...claude };
}
const loaded = (item: WorkItemDetails) => show(async () => item);
const headings = () => screen.getAllByRole("heading").map((h) => h.textContent);

describe("the work item page", () => {
  it("shows its text, criteria, tasks, discussion and details", async () => {
    const { onOpen } = loaded(full);
    await screen.findByText("Try the card again.");
    expect(headings()).toEqual([
      "Search is slow",
      "Where it stands",
      "1 of 2 tasks is done.",
      "Description by Anna L.",
      "Acceptance criteria",
      "Tasks, 1 of 2 done",
      "Discussion, 2",
      "Details",
      "Part of",
      "Code",
      "Attachments, 1",
    ]);
    const criteria = screen.getByRole("list", { name: "Acceptance criteria" });
    expect(
      within(criteria)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Never charged twice", "One email"]);
    const details = screen.getByRole("complementary", { name: "Details" });
    expect(details.textContent).toContain("AssignedYou");
    expect(details.textContent).toContain("SprintSprint 51");
    expect(details.textContent).toContain("Left8 h");
    expect(details.textContent).toContain("1 of 2 approvals");
    expect(details.textContent).toContain("answered 404");
    expect(details.textContent).toContain("3 older pull requests");
    expect(details.textContent).toContain("48 KB");
    expect(screen.getByText("2h ago")).toBeTruthy();
    expect(screen.getByText("1h ago, edited")).toBeTruthy();
    // What is going on stands before what is done.
    const tasks = screen.getAllByRole("button", { name: /#910\d/ }).map((b) => b.textContent);
    expect(tasks).toEqual(["Stop on cancel#9106 Doing", "Add the queue#9107 Done"]);
    fireEvent.click(screen.getByRole("button", { name: /Stop on cancel/ }));
    expect(onOpen).toHaveBeenCalledWith({ organization: "shop", id: 9106, title: "Stop on cancel" });
    fireEvent.click(screen.getByRole("button", { name: /Fewer lost orders/ }));
    expect(onOpen).toHaveBeenLastCalledWith({ organization: "shop", id: 8801, title: "Fewer lost orders" });
  });

  it("says once what an item with only a title lacks, and has no empty sections", async () => {
    loaded(thin);
    await screen.findByText("This item is only a title so far.");
    expect(screen.getByText("No description, no acceptance criteria, no tasks and nobody on it.")).toBeTruthy();
    expect(headings()).toEqual([
      "Search is slow",
      "Where it stands",
      "This item is only a title so far.",
      "Details",
      "Part of",
    ]);
    expect(screen.getByRole("complementary").textContent).toContain("SprintNot in one");
  });

  it("shows a bug's steps, and what its parent wants of a task beside the others", async () => {
    const parent = { ...near(9000, "Tell the customer", "inProgress"), criteria: html("<ul><li>One email</li></ul>") };
    loaded({
      ...thin,
      steps: html("Refund an order."),
      severity: "2 - High",
      foundIn: "4.18",
      related: { parent, children: [], beside: [near(9013, "Translate it", "inProgress")] },
    });
    await screen.findByText("Refund an order.");
    expect(headings()).toEqual([
      "Search is slow",
      "How to see it",
      "What it has to make true",
      "Beside it in #9000",
      "Details",
      "Part of",
    ]);
    expect(screen.getByRole("complementary").textContent).toContain("Severity2 - High");
  });

  it("shows what is known at once, then what it says now", async () => {
    let answer: (item: WorkItemDetails) => void = () => {};
    show(() => new Promise((resolve) => (answer = resolve)), { ...full, description: html("Old text") });
    await screen.findByText("Old text");
    answer({ ...full, description: html("New text") });
    await screen.findByText("New text");
    expect(screen.queryByText("Old text")).toBeNull();
  });

  it("keeps what is known when it can't be read, and says why; with nothing known it offers to try again", async () => {
    show(() => Promise.reject(new Error("answered 503")), full);
    const said = await screen.findByText(/answered 503/);
    const day = new Date(READ).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
    expect(said.textContent).toContain(`This is the item as it was read ${day}, `);
    expect(screen.getByText("Try the card again.")).toBeTruthy();
    cleanup();
    const read = vi.fn().mockRejectedValueOnce(new Error("answered 503")).mockResolvedValue(full);
    show(read);
    await screen.findByText(/answered 503/);
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByText("Try the card again.");
  });

  it("says which part couldn't be read, and shows the rest", async () => {
    loaded({ ...full, comments: { error: "comments: 503" }, related: { error: "tasks: 503" } });
    await screen.findByText(/comments: 503/);
    expect(screen.getByText(/tasks: 503/)).toBeTruthy();
    expect(screen.getByText("Try the card again.")).toBeTruthy();
    expect(screen.queryByText(/only a title/)).toBeNull();
  });

  it("says what it couldn't look up, and shows an unknown state as one", async () => {
    loaded({ ...full, failed: "states: 503", related: { parent: null, children: [near(1, "Odd", null)], beside: [] } });
    expect((await screen.findByRole("alert")).textContent).toContain("states: 503");
    expect(screen.getByRole("img", { name: "Unknown state" })).toBeTruthy();
  });

  it("reads the item again on ⌘R, and keeps its keys after Try again", async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error("503")).mockResolvedValue(full);
    const { onBack } = show(read);
    const again = await screen.findByRole("button", { name: /^Try again/ });
    again.focus();
    fireEvent.click(again);
    await screen.findByText("Try the card again.");
    fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("leaves Esc to a dialog over it, a text field and the sidebar", async () => {
    const { onBack } = loaded(full);
    await screen.findByText("Try the card again.");
    for (const [tag, role] of [
      ["div", "dialog"],
      ["div", "menu"],
      ["input", "textbox"],
      ["nav", "navigation"],
    ] as const) {
      const other = document.body.appendChild(document.createElement(tag));
      other.setAttribute("role", role);
      fireEvent.keyDown(other, { key: "Escape" });
      other.remove();
    }
    expect(onBack).not.toHaveBeenCalled();
  });

  it("starts a session from the item on S and with its button, once for a held key", async () => {
    const { onStart } = loaded(thin);
    await screen.findByText("This item is only a title so far.");
    expect(screen.queryByRole("heading", { name: "Sessions" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "s" });
    fireEvent.keyDown(document.body, { key: "s", repeat: true });
    expect(onStart).toHaveBeenCalledExactlyOnceWith(KEY);
    const details = screen.getByRole("complementary", { name: "Details" });
    fireEvent.click(within(details).getByRole("button", { name: /^Start with Claude/ }));
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  it("lists the item's sessions, newest first and done ones too, and goes to the open one on S", async () => {
    const { onStart, onSession } = show(async () => thin, null, [
      session("a", "Retry worker", { done: true, age: "3d" }),
      session("b", "Stop retries"),
      session("c", "Another item's", { item: { ...KEY, id: 1 } }),
      session("d", "Try again", { stopped: true }),
    ]);
    const list = (await screen.findByRole("heading", { name: "Sessions" })).parentElement as HTMLElement;
    const rows = within(list).getAllByRole("button");
    expect(rows.map((b) => b.textContent)).toEqual([
      "Try againWorking12m",
      "Stop retriesWorking12m",
      "Retry workerWorking3d",
    ]);
    fireEvent.click(rows[2] as HTMLElement);
    expect(onSession).toHaveBeenLastCalledWith("a");
    expect(screen.getAllByRole("button", { name: /^Go to the session/ })).toHaveLength(2);
    fireEvent.keyDown(document.body, { key: "s" });
    expect(onSession).toHaveBeenLastCalledWith("b");
    expect(onStart).not.toHaveBeenCalled();
  });

  it("goes back on Esc, and opens the details on D where they are folded", async () => {
    const { onBack } = loaded(full);
    await screen.findByText("Try the card again.");
    // What scrolls has the focus, so its keys scroll it; the window gives it the focus when it shows again.
    const page = document.activeElement as HTMLElement;
    expect(page.className).toBe("kd-item-main");
    expect(page.hasAttribute("data-view-focus")).toBe(true);
    const button = screen.getByRole("button", { name: /^Details/ });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.keyDown(page, { key: "d" });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(page, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
