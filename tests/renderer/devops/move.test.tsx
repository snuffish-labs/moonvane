// @vitest-environment jsdom
import type { Move, Moved, SprintChoice, StateChoice, Waits, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { MoveMenu, useChangeSheet } from "../../../src/renderer/devops/item/Move.js";
import { details } from "./work-item-details.js";
import { writingField } from "./writing.js";

afterEach(cleanup);

const ANNA = { id: "00000000-0000-4000-8000-000000000008", name: "Anna L." };
const ITEM: WorkItemDetails = {
  ...details(9012),
  ...{ title: "Retry card payments", state: "Active", sprint: "Payments\\Sprint 51", rev: 23, createdBy: ANNA },
  related: {
    parent: null,
    children: [details(9108), details(9109, { category: "finished" }), details(9110, { category: null })],
  },
};
const STATES: StateChoice[] = [
  { name: "New", category: "proposed" },
  { name: "Active", category: "inProgress" },
  { name: "Resolved", category: "resolved" },
];

type Shown = Pick<ComponentProps<typeof MoveMenu>, "items"> & Omit<Parameters<typeof useChangeSheet>[0], "onClosed">;
const JONAS = { id: "00000000-0000-4000-8000-000000000011", name: "Jonas Berg" };

function Page({ items, ...sheet }: Shown) {
  const button = useRef<HTMLButtonElement>(null);
  const onClosed = () => button.current?.focus();
  const moving = useChangeSheet({ ...sheet, items, onClosed });
  return (
    <>
      <MoveMenu {...{ items, button, onClosed }} load={async () => ITEM} onPick={moving.ask}>
        {ITEM.state}
      </MoveMenu>
      {moving.sheet}
    </>
  );
}

/** The item's state. `answers` are what Azure DevOps says to each Send, in turn. */
function show(...answers: (() => Promise<Moved | Waits>)[]) {
  const sent: Move[] = [];
  const states = vi.fn(async () => STATES);
  const sprints = vi.fn(async (): Promise<SprintChoice[]> => []);
  const move = vi.fn((_: unknown, asked: Move) => {
    sent.push(asked);
    return answers[sent.length - 1]?.() ?? new Promise<Moved | Waits>(() => {});
  });
  const onChanged = vi.fn();
  const onLate = vi.fn();
  const { unmount } = render(
    <Page
      {...{ onChanged, onLate }}
      items={{ states, sprints, move, edit: vi.fn(), people: async () => [JONAS], linkables: vi.fn(async () => []) }}
    />,
  );
  return { sent, states, sprints, onChanged, onLate, unmount };
}

const openMenu = () => fireEvent.click(screen.getByRole("button", { name: /^Active/ }));
/** Opens the sheet that moves it to Resolved, by its number in the menu. */
async function toResolved() {
  openMenu();
  await screen.findByRole("menuitem", { name: /Resolved/, hidden: true });
  fireEvent.keyDown(screen.getByRole("menu", { hidden: true }), { key: "3" });
  return screen.findByRole("dialog", { name: "Move Payments #9012 to Resolved" });
}
const facts = (sheet: HTMLElement) => [...sheet.querySelectorAll("dd")].slice(0, 2).map((d) => d.textContent);
const press = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const alert = async () => (await screen.findByRole("alert")).textContent;

it("offers the states it can go to, and shows all that is sent before it sends it", async () => {
  const { sent, onChanged } = show(async () => ({ state: "sent" }));
  openMenu();
  const names = (await screen.findAllByRole("menuitem", { hidden: true })).map((m) => m.textContent);
  expect(names).toEqual(["New…1", "Active✓2", "Resolved…3"]);
  // The state it is in goes nowhere.
  fireEvent.keyDown(screen.getByRole("menu", { hidden: true }), { key: "2" });
  expect(screen.queryByRole("dialog")).toBeNull();
  const sheet = await toResolved();
  expect(facts(sheet)).toEqual(["#9012 Retry card payments", "Active to Resolved"]);
  expect(sheet.textContent).toContain("One of its tasks isn't done: #9108. It stays open.");
  fireEvent.change(screen.getByRole("textbox", { name: "Comment" }), { target: { value: " In test, @Anna L. " } });
  await screen.findByText("@Anna L.", { selector: "dd > b" });
  expect(sheet.textContent).toContain("@Anna L., who gets an email");
  expect(sent).toEqual([]);
  press(/^Send 2 changes/);
  expect(sent).toEqual([
    {
      ...{ what: "state", rev: 23, from: "Active", to: "Resolved", filled: [] },
      comment: { text: "In test, @Anna L.", mentions: [{ ...ANNA, at: 9 }] },
    },
  ]);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(onChanged).toHaveBeenCalledOnce();
});

it("names someone in the team who isn't on the item, and sends nothing until the team is read", async () => {
  const { sent } = show();
  await toResolved();
  fireEvent.change(screen.getByRole("textbox", { name: "Comment" }), { target: { value: "Tested, @jonas berg" } });
  press(/^Send 2 changes/);
  expect(sent).toEqual([]);
  await screen.findByText("@jonas berg");
  press(/^Send 2 changes/);
  expect(sent[0]?.comment).toEqual({
    text: "Tested, @jonas berg",
    mentions: [{ id: JONAS.id, name: "jonas berg", at: 8 }],
  });
});

it("is done with a move that waits while you are offline", async () => {
  const { onLate } = show(async () => ({ state: "waits" }));
  await toResolved();
  press(/^Send 1 change/);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(onLate).not.toHaveBeenCalled();
});

it("asks for the field a rule wants, in Azure DevOps's words, and sends it with the move", async () => {
  const asks = [{ field: "Shop.Reason", name: "Resolved Reason", values: ["Fixed", "As designed"] }];
  const { sent } = show(
    async () => ({ state: "refused", error: "Rule Error for field Resolved Reason.", mayNot: null, asks }),
    async () => ({ state: "sent" }),
  );
  await toResolved();
  press(/^Send 1 change/);
  expect(await alert()).toBe("Azure DevOps didn't take itRule Error for field Resolved Reason.");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Send 2 changes/ }).disabled).toBe(true);
  fireEvent.change(screen.getByRole("combobox", { name: "Resolved Reason" }), { target: { value: "Fixed" } });
  press(/^Send 2 changes/);
  expect(sent[1]).toMatchObject({ comment: null, filled: [{ field: "Shop.Reason", value: "Fixed" }] });
});

it("asks for a comment when a rule wants one, in the field it has", async () => {
  const asks = [{ field: "System.History", name: "History", values: [] }];
  const { sent } = show(async () => ({ state: "refused", error: "Say why.", mayNot: null, asks }));
  await toResolved();
  press(/^Send 1 change/);
  await alert();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Send 1 change/ }).disabled).toBe(true);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Tested" } });
  press(/^Send 2 changes/);
  expect(sent[1]).toMatchObject({ comment: { text: "Tested" }, filled: [] });
});

it("keeps your comment when the sheet is closed, and gives the focus back", async () => {
  show();
  await toResolved();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "In test" } });
  press(/^Cancel/);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Active/ })));
  await toResolved();
  expect(writingField().value).toBe("In test");
});

it("stops when someone moved it meanwhile, and has it read again", async () => {
  const { onChanged } = show(async () => ({ state: "changed", now: "Closed" }));
  await toResolved();
  press(/^Send/);
  expect(await alert()).toContain("Someone moved it to Closed. Nothing was sent.");
  expect(screen.queryByRole("button", { name: /^Send|^Try again/ })).toBeNull();
  expect(onChanged).toHaveBeenCalledOnce();
});

it("can be tried again when no answer came, and keeps what you wrote", async () => {
  const { sent, onChanged } = show(async () => ({ state: "unsure", error: "fetch failed", tries: [] }));
  await toResolved();
  fireEvent.change(screen.getByRole("textbox", { name: "Comment" }), { target: { value: "In test" } });
  press(/^Send/);
  expect(await alert()).toContain("it may have moved");
  expect(onChanged).toHaveBeenCalledOnce();
  press(/^Try again/);
  expect(sent[1]).toEqual(sent[0]);
});

it("isn't sent by the keys that opened the sheet while they are held down", async () => {
  const { sent } = show();
  const sheet = await toResolved();
  fireEvent.keyDown(sheet, { key: "Enter", ctrlKey: true, repeat: true });
  expect(sent).toEqual([]);
  fireEvent.keyDown(sheet, { key: "Enter", ctrlKey: true });
  expect(sent).toHaveLength(1);
});

it("says what became of a move whose sheet is gone", async () => {
  let answer: (moved: Moved) => void = () => {};
  const { onLate, unmount } = show(() => new Promise((resolve) => (answer = resolve)));
  await toResolved();
  press(/^Send/);
  unmount();
  answer({ state: "refused", error: "Not now", mayNot: null, asks: [] });
  await waitFor(() =>
    expect(onLate).toHaveBeenCalledWith("Move Payments #9012 to Resolved: Azure DevOps didn't take it. Not now"),
  );
});

it("says why it can't tell where the item can go", async () => {
  const { states } = show();
  states.mockRejectedValueOnce(new Error("offline"));
  openMenu();
  expect((await screen.findByRole("alert", { hidden: true })).textContent).toContain("offline");
});

it("offers the next sprint and the backlog, and says what stays behind", async () => {
  const { sent, sprints } = show(async () => ({ state: "changed", now: "Payments\\Sprint 53" }));
  sprints.mockResolvedValue([
    { kind: "sprint", name: "Sprint 52", path: "Payments\\Sprint 52" },
    { kind: "backlog", name: "Backlog", path: "Payments" },
  ]);
  openMenu();
  await screen.findByRole("menuitem", { name: /Backlog/, hidden: true });
  const names = screen.getAllByRole("menuitem", { hidden: true }).map((m) => m.textContent);
  expect(names.slice(3)).toEqual(["Sprint 52…N", "Backlog…B"]);
  fireEvent.keyDown(screen.getByRole("menu", { hidden: true }), { key: "n" });
  const sheet = await screen.findByRole("dialog", { name: "Move Payments #9012 to Sprint 52" });
  expect(facts(sheet)[1]).toBe("Sprint 51 to Sprint 52");
  expect(sheet.textContent).toContain("One of its tasks isn't done: #9108. It stays in its sprint.");
  press(/^Send 1 change/);
  expect(sent).toEqual([
    {
      ...{ what: "sprint", rev: 23, from: "Payments\\Sprint 51", to: "Payments\\Sprint 52" },
      ...{ comment: null, filled: [] },
    },
  ]);
  expect(await alert()).toContain("Someone moved it to Sprint 53. Nothing was sent.");
});

it("offers the states while the sprints are still being read", async () => {
  const { sprints } = show();
  sprints.mockReturnValue(new Promise(() => {}));
  await toResolved();
});

it("still offers the states when the sprints can't be read, and says why", async () => {
  const { sprints } = show();
  sprints.mockRejectedValue(new Error("Azure DevOps answered 503."));
  openMenu();
  expect(await screen.findAllByRole("menuitem", { hidden: true })).toHaveLength(3);
  expect((await screen.findByRole("alert", { hidden: true })).textContent).toBe(
    "Couldn't read the sprints. Azure DevOps answered 503.",
  );
});
