// @vitest-environment jsdom

import type { FoundItem, FoundWork, Sent, Work, WorkSearch } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { narrowTo } from "../../../src/renderer/places/narrowed.js";
import { inAzure, onGitHub, type Place } from "../../../src/shared/place.js";
import { rightClick } from "../../helpers/right-click.js";
import "../../helpers/setup-ui-sdk.js";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import { DEVOPS_START, type DevOpsAt } from "../../../src/renderer/devops/place.js";
import { AllItems, newOnes, searchLead } from "../../../src/renderer/devops/search/AllItems.js";
import { useSearch } from "../../../src/renderer/devops/search/useSearch.js";
import { Claude } from "../../../src/renderer/devops/with-claude.js";
import type { SearchBridge } from "../../../src/shared/ipc.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";
import { NOTHING_RAN, NOTHING_WAITS } from "./no-outbox.js";
import { details } from "./work-item-details.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

const NOW = Date.parse("2026-12-22T12:00:00Z");
const DAY = 24 * 60 * 60_000;
const team = { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Checkout" };

const item = (id: number, over: Partial<FoundItem> = {}): FoundItem => ({
  organization: "shop",
  project: "Payments",
  id,
  type: "Bug",
  title: `Item ${id}`,
  state: "New",
  category: "proposed",
  sprint: "Payments\\Sprint 51",
  created: new Date(NOW - 30 * DAY).toISOString(),
  changed: new Date(NOW - 2 * DAY).toISOString(),
  parent: null,
  assigned: null,
  url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
  ...over,
});

const found = (items: FoundItem[], over: Partial<FoundWork> = {}): FoundWork => ({
  team,
  total: items.length,
  old: 0,
  items,
  rest: [],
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

/** The tab as Work holds it. */
function Tab(props: {
  bridge: SearchBridge;
  work: Work;
  onSettings: () => void;
  onOpen: (item: object) => void;
  onMove: () => void;
  onError: () => void;
}) {
  const [at, setAt] = useState(DEVOPS_START.all);
  const { search, readMore, readNow } = useSearch({
    ...props,
    shown: true,
    azure: true,
    gitHub: false,
    place: null,
    team: null,
    from: "",
    asked: at,
  });
  return (
    <>
      <button type="button">Sidebar</button>
      <section>
        <Claude value={{ sessions: [], onStart: vi.fn(), onSession: vi.fn() }}>
          <AllItems
            {...{ search, place: null, at, now: NOW }}
            onAt={(change) => setAt((was) => ({ ...was, ...change }))}
            onMore={readMore}
            onReadNow={readNow}
            onSettings={props.onSettings}
            onOpen={props.onOpen}
            onMove={props.onMove}
            onError={props.onError}
          />
        </Claude>
      </section>
    </>
  );
}

function show(find: SearchBridge["find"], more: SearchBridge["more"] = vi.fn()) {
  const bridge = { find, issues: async () => null, more };
  const onSettings = vi.fn();
  const onOpen = vi.fn();
  const onMove = vi.fn();
  const onError = vi.fn();
  const tab = (work: Work) => <Tab {...{ bridge, work, onSettings, onOpen, onMove, onError }} />;
  const { rerender } = render(tab(SYNCED));
  return {
    work: (next: Work) => rerender(tab(next)),
    onSettings,
    onMove,
    onError,
    onOpen,
    field: screen.queryByRole("textbox", { name: "Find by words or number" }) as HTMLElement,
  };
}
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

it("lists every open item, with what it is part of, who has it and where it stands", async () => {
  const items = [
    item(9063, { parent: { id: 1, title: "Fewer lost orders" }, assigned: { name: "Anna Lind" } }),
    item(9052, { assigned: { name: "Sam", you: true }, sprint: "Payments" }),
  ];
  const { onOpen } = show(async () => found(items, { total: 214, old: 31 }));
  expect((await screen.findByRole("heading", { name: /214 open/ })).textContent).toBe(
    "214 open items, 31 of them older than a year.",
  );
  const [first, second] = screen.getAllByRole("listitem");
  expect(first?.textContent).toBe("Item 9063Payments #9063 NewSprint 51Fewer lost ordersALAnna Lind2d");
  expect(second?.textContent).toContain("NewNo parentSYou2d");
  fireEvent.click(within(first as HTMLElement).getByRole("button"));
  expect(onOpen).toHaveBeenCalledWith({ organization: "shop", id: 9063, title: "Item 9063" });
});

it("searches once typing rests, and shows only what the last words found", async () => {
  vi.useFakeTimers();
  const answers = new Map<string, (work: FoundWork) => void>();
  const find = vi.fn(({ words }: WorkSearch) => new Promise<FoundWork>((resolve) => answers.set(words, resolve)));
  const { field } = show(find);
  await act(() => vi.advanceTimersByTimeAsync(0));
  await act(async () => answers.get("")?.(found([item(1)])));
  type(field, "ref");
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(find).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(250));
  type(field, "refund");
  await act(() => vi.advanceTimersByTimeAsync(250));
  expect(find.mock.calls.map(([s]) => s.words)).toEqual(["", "ref", "refund"]);
  await act(async () => answers.get("refund")?.(found([item(2)], { old: null })));
  await act(async () => answers.get("ref")?.(found([item(3)], { old: null })));
  expect(screen.getByRole("heading", { name: "1 item with “refund”." })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Item 2" })).toBeTruthy();
});

it("marks the words you look for in the titles it found, and no words while you look for none", async () => {
  vi.useFakeTimers();
  const find = vi.fn(async ({ words }: WorkSearch) =>
    found([item(1, { title: "Refund the order, and the Refunds page" })], words ? { old: null } : {}),
  );
  const { field } = show(find);
  await act(() => vi.advanceTimersByTimeAsync(0));
  const marks = () => [...screen.getByRole("listitem").querySelectorAll("mark")].map((m) => m.textContent);
  expect(marks()).toEqual([]);
  type(field, "refund order");
  await act(() => vi.advanceTimersByTimeAsync(250));
  expect(marks()).toEqual(["Refund", "order", "Refund"]);
  // A number is found with or without its #, so its # isn't looked for in the title.
  type(field, "#1 page");
  await act(() => vi.advanceTimersByTimeAsync(250));
  expect(marks()).toEqual(["page"]);
  // The row is still named by its whole title.
  expect(screen.getByRole("button", { name: "Refund the order, and the Refunds page" })).toBeTruthy();
});

it("says who has an item on its picture, for a list too narrow for names", async () => {
  show(async () =>
    found([item(1, { assigned: { name: "Anna Lind" } }), item(2), item(3, { assigned: { name: "Sam", you: true } })]),
  );
  await screen.findByRole("button", { name: "Item 1" });
  expect(
    screen.getAllByRole("listitem").map((row) => row.querySelector("[title]:not(button)")?.getAttribute("title")),
  ).toEqual(["Anna Lind", "Nobody", "You"]);
});

it("goes to the field on /, to the first row on ↵, and clears on Esc", async () => {
  const { field } = show(async () => found([item(1), item(2)]));
  await screen.findByRole("button", { name: "Item 1" });
  fireEvent.keyDown(document.body, { key: "/" });
  expect(document.activeElement).toBe(field);
  fireEvent.keyDown(field, { key: "Escape" });
  field.blur();
  fireEvent.keyDown(document.body, { key: "f", ctrlKey: true });
  expect(document.activeElement).toBe(field);
  fireEvent.keyDown(field, { key: "Enter" });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 1" }));
  type(field, "refund");
  fireEvent.keyDown(field, { key: "Escape" });
  expect((field as HTMLInputElement).value).toBe("");
  // From a row too.
  type(field, "refund");
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 1" }), { key: "Escape" });
  expect((field as HTMLInputElement).value).toBe("");
});

it("offers Azure DevOps's own search when nothing matches, and to clear the words", async () => {
  const { field } = show(async ({ words }) => (words ? found([], { old: null }) : found([item(1)])));
  type(field, "gift & card");
  const there = await screen.findByRole("link", { name: "Search there ↗" });
  expect(there.getAttribute("href")).toBe(
    "https://dev.azure.com/shop/Payments/_search?type=workitem&text=gift%20%26%20card",
  );
  expect(screen.getByRole("heading").textContent).toBe("No items with “gift & card”.");
  fireEvent.click(screen.getByRole("button", { name: /^Clear/ }));
  expect(await screen.findByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("reads the next ones at the end of the list, and says why when it can't", async () => {
  const more = vi
    .fn<SearchBridge["more"]>()
    .mockRejectedValueOnce(new Error("Azure DevOps answered 503"))
    .mockResolvedValueOnce([item(2)]);
  show(async () => found([item(1)], { total: 2, rest: [2] }), more);
  expect((await screen.findByRole("alert")).textContent).toContain("Azure DevOps answered 503");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: "Item 2" })).toBeTruthy();
  expect(more.mock.calls).toEqual([
    [team, [2]],
    [team, [2]],
  ]);
  expect(screen.queryByText("Reading more…")).toBeNull();
});

it("says why the items couldn't be read, and reads them again", async () => {
  const find = vi
    .fn<SearchBridge["find"]>()
    .mockRejectedValueOnce(new Error("No network"))
    .mockResolvedValue(found([]));
  show(find);
  expect(await screen.findByText("Couldn't read the items. No network.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Try again/ }));
  await waitFor(() => expect(screen.getByRole("heading").textContent).toBe("Nothing is open."));
});

it("keeps what a later search found when the next page of the one before comes after it", async () => {
  let page: (items: FoundItem[]) => void = () => {};
  const more = () => new Promise<FoundItem[]>((resolve) => (page = resolve));
  const { field } = show(
    async ({ words }) => (words ? found([item(3)], { old: null }) : found([item(1)], { total: 2, rest: [2] })),
    more,
  );
  await screen.findByRole("button", { name: "Item 1" });
  type(field, "refund");
  await screen.findByRole("button", { name: "Item 3" });
  await act(async () => page([item(2)]));
  expect(screen.getByRole("button", { name: "Item 3" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Item 2" })).toBeNull();
});

/** All of Work on All items, and the palette, which opens an item over what shows. */
function View(props: Omit<ComponentProps<typeof DevOpsView>, "at" | "onAt">) {
  const [at, setAt] = useState<DevOpsAt>({ ...DEVOPS_START, tab: "all" });
  const open = [{ organization: "shop", id: 7, title: "Item 7" }];
  return (
    <>
      <button type="button" onClick={() => setAt((was) => ({ ...was, open }))}>
        Item 7 in the palette
      </button>
      <DevOpsView {...props} at={at} onAt={setAt} />
    </>
  );
}

it("keeps to the words you typed since when a comment you sent from an item arrives late", async () => {
  const find = vi.fn(async ({ words }: WorkSearch) => found([words ? item(2) : item(1)], words ? { old: null } : {}));
  let arrive: (sent: Sent) => void = () => {};
  const comment = vi.fn(() => new Promise<Sent>((resolve) => (arrive = resolve)));
  const never = () => new Promise<never>(() => {});
  const props: ComponentProps<typeof View> = {
    ...{
      work: SYNCED,
      now: NOW,
      discussions: { state: "syncing" },
      builds: [],
      outbox: NOTHING_WAITS,
      pipelines: NOTHING_RAN,
    },
    items: {
      ...{ known: async () => null, read: async ({ id }) => details(id), comment, people: async () => [] },
      ...{ start: vi.fn(), picture: vi.fn(), organizations: vi.fn(), states: vi.fn(), sprints: vi.fn() },
      ...{ move: vi.fn(), edit: vi.fn(), link: vi.fn(), check: vi.fn(), history: vi.fn(), split: vi.fn() },
      ...{ teammates: vi.fn(), linkables: async () => [], createTasks: vi.fn(), draft: vi.fn(), sumUp: vi.fn() },
    },
    sprint: {
      ...{ onTeam: () => () => {}, read: never, known: never, sizes: never, drop: never, teams: never },
      ...{ follow: never, onLooks: () => () => {}, look: never },
    },
    search: { find, issues: async () => null, more: never },
    claude: { sessions: [], onStart: vi.fn(), onSession: vi.fn() },
    keeping: { onKept: () => () => {}, keep: never },
    ...{ onStandUp: never, onSetAside: vi.fn(), onWords: vi.fn(), onFix: vi.fn(), onError: vi.fn() },
    ...{ onReadNow: vi.fn(), onSignIn: vi.fn() },
  };
  render(<View {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Item 1" }));
  type(await screen.findByRole("textbox", { name: "Write to the team on #1" }), "Only the fee.");
  fireEvent.click(screen.getByRole("button", { name: /^Post to #1/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^Send/ }));
  expect(comment).toHaveBeenCalledOnce();
  // The sheet can't be closed while it sends, but another item takes its place, and Esc there goes to the list.
  fireEvent.click(screen.getByText("Item 7 in the palette"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.keyDown(document.body, { key: "Escape" });
  type(await screen.findByRole("textbox", { name: "Find by words or number" }), "refund");
  await screen.findByRole("heading", { name: "1 item with “refund”." });
  const asked = find.mock.calls.length;
  await act(async () => arrive({ state: "sent" }));
  // What you sent may have changed the list, so it is read again.
  expect(find.mock.calls.slice(asked).map(([s]) => s.words)).toEqual(["refund"]);
  expect(screen.getByRole("heading", { name: "1 item with “refund”." })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Item 2" })).toBeTruthy();
});

it("offers a new sign-in when Azure DevOps refuses this one, and searches again after it", async () => {
  const refused = "Azure DevOps refused the sign-in";
  const find = vi
    .fn<SearchBridge["find"]>()
    .mockResolvedValueOnce({ refused })
    .mockResolvedValue(found([item(1)]));
  const { onSettings, work } = show(find);
  fireEvent.click(await screen.findByRole("button", { name: /^Sign in again/ }));
  expect(onSettings).toHaveBeenCalledOnce();
  work({ ...SYNCED, error: refused, signInRefused: true });
  expect(find).toHaveBeenCalledTimes(1);
  work({ ...SYNCED });
  expect(await screen.findByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("leaves its keys alone while the focus is outside Work", async () => {
  const { field } = show(async () => found([item(1)]));
  await screen.findByRole("button", { name: "Item 1" });
  type(field, "refund");
  const sidebar = screen.getByRole("button", { name: "Sidebar" });
  sidebar.focus();
  fireEvent.keyDown(sidebar, { key: "Escape" });
  expect((field as HTMLInputElement).value).toBe("refund");
  fireEvent.keyDown(sidebar, { key: "/" });
  expect(document.activeElement).toBe(sidebar);
});

it("asks for a team when you follow none", async () => {
  const { onSettings } = show(async () => null);
  fireEvent.click(await screen.findByRole("button", { name: /Open Settings/ }));
  expect(onSettings).toHaveBeenCalledOnce();
});

it("says what is new, and the newest that nobody has", () => {
  const fresh = (id: number, name?: string) =>
    item(id, { created: new Date(NOW - DAY).toISOString(), assigned: name ? { name } : null });
  expect(newOnes(found([fresh(3, "Anna"), fresh(2), item(1)]), NOW)).toBe(
    "2 came in over the last week. #2 has nobody.",
  );
  expect(newOnes(found([fresh(3, "Anna")], { rest: [2] }), NOW)).toBe("At least 1 came in over the last week.");
  expect(newOnes(found([item(1)]), NOW)).toBe("None came in over the last week.");
  const open = { words: "", order: "created", done: false } as const;
  expect(searchLead(found([item(1)]), open)).toBe("1 open item");
  // All that Azure DevOps gives numbers for.
  expect(searchLead(found([item(1)], { total: 19_999 }), open)).toBe("19,999 or more open items");
});

it("lists done ones too, and what moved last first, from the View menu on V", async () => {
  const find = vi.fn(async (_: WorkSearch) => found([item(1)]));
  show(find);
  await screen.findByRole("heading", { name: "1 open item." });
  const pick = async (name: string) => {
    await act(async () => void fireEvent.keyDown(document.body, { key: "v" }));
    fireEvent.click(await screen.findByRole("menuitem", { name }));
  };
  await pick("Moved last");
  expect(await screen.findByText("Last moved 2d ago: “Item 1”.")).toBeTruthy();
  expect(find).toHaveBeenLastCalledWith({ words: "", order: "changed", done: false });
  await pick("Done items too");
  expect(await screen.findByRole("heading", { name: "1 item." })).toBeTruthy();
  expect(find).toHaveBeenLastCalledWith({ words: "", order: "changed", done: true });
  expect(screen.getByRole("button", { name: /^Moved last, open and done/ })).toBeTruthy();
});

it("blurs the search field on the second Esc and shows EmptyState when nothing is open", async () => {
  const find = vi.fn(async (_: WorkSearch) => found([]));
  const { field } = show(find);
  expect(await screen.findByText("Nothing is open in this project right now.")).toBeTruthy();
  fireEvent.keyDown(document.body, { key: "/" });
  expect(document.activeElement).toBe(field);
  fireEvent.keyDown(field, { key: "Escape" });
  expect(document.activeElement).not.toBe(field);
  fireEvent.click(screen.getByRole("button", { name: "Show done items" }));
  expect(await screen.findByText("This project has no work items yet.")).toBeTruthy();
});

describe.each(NEW_KEYS)("a shortcut changed to %s", (key) => {
  // jsdom is no Mac.
  const chip = keyText(key, false);
  const pressNew = (on: Element = document.body) => pressKey(key, on, { mac: false });

  it("goes to the field that finds", async () => {
    bindKeys({ "devops.find": key });
    const { field } = show(async () => found([item(1)]));
    await screen.findByRole("button", { name: "Item 1" });
    expect(field.parentElement?.textContent).toContain(chip);
    fireEvent.keyDown(document.body, { key: "/" });
    expect(document.activeElement).not.toBe(field);
    pressNew();
    expect(document.activeElement).toBe(field);
  });

  it("opens the View menu", async () => {
    bindKeys({ "devops.itemsView": key });
    show(async () => found([item(1)]));
    await screen.findByRole("heading", { name: "1 open item." });
    expect(screen.getByRole("button", { name: /^Newest first/ }).textContent).toContain(chip);
    await act(async () => void fireEvent.keyDown(document.body, { key: "v" }));
    expect(screen.queryByRole("menu", { hidden: true })).toBeNull();
    await act(async () => pressNew());
    expect(screen.getByRole("menu", { hidden: true })).toBeTruthy();
  });

  it("shows on what searches again after a failure", async () => {
    bindKeys({ "devops.refresh": key });
    show(async () => Promise.reject(new Error("Azure DevOps answered 503.")));
    expect((await screen.findByRole("button", { name: /^Try again/ })).textContent).toBe(`Try again${chip}`);
  });
});

describe("narrowed to one place", () => {
  const atlas = onGitHub("example-labs", "atlas");
  const payments = inAzure("shop", "Payments");
  const asked = DEVOPS_START.all;
  const look = async (place: Place | null, next: string | null = null) => {
    const find = vi.fn(async () => ({ items: [], rest: [], total: 0, old: null, team }) as unknown as FoundWork);
    const issues = vi.fn(async () => ({ items: [item(7) as never], total: 60, old: null, next, missing: [] }));
    const bridge = { find, issues, more: vi.fn() };
    const { result } = renderHook(() =>
      useSearch({ bridge, shown: true, azure: true, gitHub: true, place, team, from: "", work: SYNCED, asked }),
    );
    await waitFor(() => expect(result.current.search.state).toBe("found"));
    return { find, issues, result };
  };

  it("asks only where that place is, and there for it alone, also for the next page", async () => {
    const hub = await look(atlas, "p2");
    expect(hub.find).not.toHaveBeenCalled();
    act(() => hub.result.current.readMore());
    expect(hub.issues.mock.calls.map((c: unknown[]) => c.slice(1))).toEqual([
      [null, "example-labs/atlas"],
      ["p2", "example-labs/atlas"],
    ]);
    const azure = await look(payments);
    expect(azure.find).toHaveBeenCalledOnce();
    expect(azure.issues).not.toHaveBeenCalled();
    const all = await look(null);
    expect(all.issues).toHaveBeenCalledWith(expect.anything(), null, null);
    expect(all.find).toHaveBeenCalledOnce();
  });

  it("waits until it knows which team you follow", async () => {
    const bridge = { find: vi.fn(async () => null), issues: vi.fn(async () => null), more: vi.fn() };
    const given = { bridge, shown: true, azure: true, gitHub: true, place: payments, from: "", work: SYNCED, asked };
    const { result, rerender } = renderHook(
      (over: { team: typeof team | undefined }) => useSearch({ ...given, ...over }),
      {
        initialProps: { team: undefined } as { team: typeof team | undefined },
      },
    );
    await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(result.current.search.state).toBe("reading");
    rerender({ team });
    await waitFor(() => expect(bridge.find).toHaveBeenCalledOnce());
  });

  it("says so for a place that isn't looked in, and has the others back", async () => {
    const { find, issues, result } = await look(inAzure("shop", "Checkout"));
    expect([find.mock.calls, issues.mock.calls]).toEqual([[], []]);
    act(() => narrowTo(inAzure("shop", "Checkout")));
    const nothing = {
      onAt: vi.fn(),
      onMore: vi.fn(),
      onReadNow: vi.fn(),
      onSettings: vi.fn(),
      onOpen: vi.fn(),
      onMove: vi.fn(),
      onError: vi.fn(),
    };
    render(
      <AllItems search={result.current.search} place={inAzure("shop", "Checkout")} at={asked} now={NOW} {...nothing} />,
    );
    expect(screen.getByText(/^Checkout isn't looked in here/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show everywhere" }));
    expect(localStorage.length).toBe(0);
  });
});

it("opens, moves and copies the link of an item from its row's menu", async () => {
  const writeText = vi.fn(async () => Promise.reject(new Error("denied")));
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const { onOpen, onMove, onError } = show(async () => found([item(1), item(2)]));
  const row = await screen.findByRole("button", { name: "Item 2" });
  const menu = await rightClick(row, /#2/);
  expect(menu.rows).toEqual(["Open↵", "Start with ClaudeS", "MoveM", "Copy link"]);
  menu.pick(/^Copy link/);
  await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("Couldn't copy the link: denied"));
  (await rightClick(row, /#2/)).pick(/^Move/);
  expect(onMove).toHaveBeenCalledWith({ organization: "shop", id: 2 }, row.closest(".kd-list-row"));
  expect(row.getAttribute("aria-current")).toBe("true");
  (await rightClick(row, /#2/)).pick(/^Open/);
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
});
