// @vitest-environment jsdom

import type { FoundItem, FoundWork } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AllItems, newOnes, searchLead } from "../../../src/renderer/devops/search/AllItems.js";
import type { SearchBridge } from "../../../src/shared/ipc.js";

afterEach(() => {
  cleanup();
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

function show(find: SearchBridge["find"], more: SearchBridge["more"] = vi.fn()) {
  const onSettings = vi.fn();
  const onOpen = vi.fn();
  render(<AllItems bridge={{ find, more }} now={NOW} onSettings={onSettings} onOpen={onOpen} />);
  return {
    onSettings,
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
    "214 open items, 31 of them older than a year",
  );
  const [first, second] = screen.getAllByRole("listitem");
  expect(first?.textContent).toBe("Item 9063 #9063Fewer lost ordersALAnna LindNewSprint 512d");
  expect(second?.textContent).toContain("No parentSYouNew2d");
  fireEvent.click(within(first as HTMLElement).getByRole("button"));
  expect(onOpen).toHaveBeenCalledWith({ organization: "shop", id: 9063, title: "Item 9063" });
});

it("searches once typing rests, and shows only what the last words found", async () => {
  vi.useFakeTimers();
  const answers = new Map<string, (work: FoundWork) => void>();
  const find = vi.fn((words: string) => new Promise<FoundWork>((resolve) => answers.set(words, resolve)));
  const { field } = show(find);
  await act(() => vi.advanceTimersByTimeAsync(0));
  await act(async () => answers.get("")?.(found([item(1)])));
  type(field, "ref");
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(find).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(250));
  type(field, "refund");
  await act(() => vi.advanceTimersByTimeAsync(250));
  expect(find.mock.calls).toEqual([[""], ["ref"], ["refund"]]);
  await act(async () => answers.get("refund")?.(found([item(2)], { old: null })));
  await act(async () => answers.get("ref")?.(found([item(3)], { old: null })));
  expect(screen.getByRole("heading", { name: "1 item with “refund”" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Item 2" })).toBeTruthy();
});

it("goes to the field on /, to the first row on ↵, and clears on Esc", async () => {
  const { field } = show(async () => found([item(1), item(2)]));
  await screen.findByRole("button", { name: "Item 1" });
  fireEvent.keyDown(document.body, { key: "/" });
  expect(document.activeElement).toBe(field);
  fireEvent.keyDown(field, { key: "Enter" });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 1" }));
  type(field, "refund");
  fireEvent.keyDown(field, { key: "Escape" });
  expect((field as HTMLInputElement).value).toBe("");
});

it("offers Azure DevOps's own search when nothing matches, and to clear the words", async () => {
  const { field } = show(async (words) => (words ? found([], { old: null }) : found([item(1)])));
  type(field, "gift & card");
  const there = await screen.findByRole("link", { name: "Search there ↗" });
  expect(there.getAttribute("href")).toBe(
    "https://dev.azure.com/shop/Payments/_search?type=workitem&text=gift%20%26%20card",
  );
  expect(screen.getByRole("heading").textContent).toBe("No items with “gift & card”");
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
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
  expect(await screen.findByText("Couldn't read the items. No network")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.getByRole("heading").textContent).toBe("Nothing is open"));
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
  expect(searchLead(found([item(1)]), "")).toBe("1 open item");
});
