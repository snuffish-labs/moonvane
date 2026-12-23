// @vitest-environment jsdom
import type { Edit, Moved, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, useEffect, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { Editing } from "../../../src/renderer/devops/item/Edit.js";
import { WorkItemPage } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { Claude } from "../../../src/renderer/devops/with-claude.js";
import { html, details as itemOf } from "./work-item-details.js";

afterEach(cleanup);

const STORY = itemOf(9012, {
  ...{ type: "User Story", title: "Retry card payments", rev: 23 },
  description: html("<div>Try the card <b>again</b>.</div>"),
  criteria: html("<ul><li>Never charged twice</li></ul>"),
});

/** The page as the window shows it, which keeps what you write. */
function Page(
  props: Pick<ComponentProps<typeof WorkItemPage>, "items" | "onBack"> & {
    item: WorkItemDetails;
    shown: boolean;
    onLate: (why: string) => void;
    kept: { editing?: Editing | undefined };
  },
) {
  const { item, items, onBack, onLate, kept, shown } = props;
  const [editing, setEditing] = useState<Editing>();
  useEffect(() => {
    kept.editing = editing;
  });
  if (!shown) return null;
  return (
    <Claude value={{ sessions: [], onStart: vi.fn(), onSession: vi.fn() }}>
      <WorkItemPage
        {...{ item, items, onBack, editing }}
        {...{ from: "My work", now: 0, onOpen: vi.fn(), onSettings: vi.fn() }}
        onEditing={setEditing}
        drafting={{ draft: undefined, onDraft: vi.fn(), onLate }}
      />
    </Claude>
  );
}

/** The page. `answers` are what Azure DevOps says to each Send. */
async function open(item: WorkItemDetails, ...answers: (() => Promise<Moved>)[]) {
  const sent: Edit[] = [];
  const edit = vi.fn((_: unknown, asked: Edit) => {
    sent.push(asked);
    return answers[sent.length - 1]?.() ?? new Promise<Moved>(() => {});
  });
  const items = {
    ...{ known: async () => null, read: vi.fn(async () => item), start: vi.fn(), organizations: vi.fn() },
    ...{
      picture: vi.fn(),
      comment: vi.fn(),
      check: vi.fn(),
      states: vi.fn(),
      sprints: vi.fn(),
      move: vi.fn(),
      link: vi.fn(),
      split: vi.fn(),
      teammates: vi.fn(),
      createTasks: vi.fn(),
      draft: vi.fn(),
      sumUp: vi.fn(),
      history: vi.fn(),
      edit,
    },
  };
  const onBack = vi.fn();
  const onLate = vi.fn();
  const kept: { editing?: Editing | undefined } = {};
  const page = (shown: boolean) => <Page {...{ item, items, onBack, onLate, kept, shown }} />;
  const { rerender } = render(page(true));
  await screen.findByText(item.state, { selector: "dd" });
  return { sent, items, onBack, onLate, kept, show: (shown: boolean) => rerender(page(shown)) };
}

const key = (k: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k });
const field = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });
const write = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const send = () => fireEvent.click(screen.getByRole("button", { name: /^Send 1 change/ }));
const DESCRIPTION = "The description of #9012";

it("edits the description on I, shows how it was and will be, and sends it only from the sheet", async () => {
  const { sent, items } = await open(STORY, async () => ({ state: "sent" }));
  key("i");
  expect(document.activeElement).toBe(field(DESCRIPTION));
  expect(field(DESCRIPTION).value).toBe("Try the card **again**.");
  write(DESCRIPTION, "Try the card **again**.\n- At most three times");
  fireEvent.keyDown(field(DESCRIPTION), { key: "Enter", ctrlKey: true });
  const sheet = await screen.findByRole("dialog", { name: "Edit #9012's description" });
  expect([...sheet.querySelectorAll("dd")].slice(1, 3).map((d) => d.textContent)).toEqual([
    "Try the card again.",
    "Try the card again.At most three times",
  ]);
  expect(sent).toEqual([]);
  send();
  expect(sent).toEqual([
    {
      ...{ what: "description", markdown: false, rev: 23, comment: null, filled: [] },
      from: "<div>Try the card <b>again</b>.</div>",
      to: "<div>Try the card <b>again</b>.</div><ul><li>At most three times</li></ul>",
    },
  ]);
  await waitFor(() => expect(screen.queryByRole("textbox", { name: DESCRIPTION })).toBeNull());
  await waitFor(() => expect(items.read).toHaveBeenCalledTimes(2));
  expect(document.activeElement?.className).toBe("kd-item-main");
});

it("sends a Markdown text as it was typed", async () => {
  const { sent } = await open({ ...STORY, description: { format: "markdown", text: "Try *again*" } });
  key("i");
  write(DESCRIPTION, "Try __again__");
  fireEvent.click(screen.getByRole("button", { name: /^Save to #9012/ }));
  send();
  expect(sent[0]).toMatchObject({ markdown: true, from: "Try *again*", to: "Try __again__" });
});

it("has nothing to save until the text says something else", async () => {
  await open(STORY);
  key("i");
  const save = screen.getByRole<HTMLButtonElement>("button", { name: /^Save/ });
  expect(save.disabled).toBe(true);
  write(DESCRIPTION, "Try the card **again**.\n");
  expect(save.disabled).toBe(true);
  write(DESCRIPTION, "");
  expect(save.disabled).toBe(false);
});

it("edits the title and the criteria from their buttons, and never saves an empty title", async () => {
  const { sent } = await open(STORY, async () => ({ state: "sent" }));
  fireEvent.click(screen.getByRole("button", { name: /Edit the title/ }));
  write("The title of #9012", " ");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Save/ }).disabled).toBe(true);
  write("The title of #9012", "Retry declined cards ");
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  expect(screen.getByRole("dialog").textContent).toContain("Retry card payments to Retry declined cards");
  send();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: /Edit the acceptance criteria/ }));
  write("The acceptance criteria of #9012", "- Never charged twice\n- One email");
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  send();
  expect(sent).toMatchObject([
    { what: "title", from: "Retry card payments", to: "Retry declined cards" },
    { what: "criteria", to: "<ul><li>Never charged twice</li><li>One email</li></ul>" },
  ]);
});

it("leaves the text as it was on Esc, which goes back only once nothing is written", async () => {
  const { onBack, kept } = await open(STORY);
  key("i");
  write(DESCRIPTION, "Something else");
  key("Escape");
  expect(kept.editing).toBeUndefined();
  expect(onBack).not.toHaveBeenCalled();
  expect(document.activeElement?.className).toBe("kd-item-main");
  key("Escape");
  expect(onBack).toHaveBeenCalledOnce();
});

it("keeps what you wrote while another view shows, and when the sheet is closed", async () => {
  const { show } = await open(STORY);
  key("i");
  write(DESCRIPTION, "Half a th");
  show(false);
  show(true);
  await waitFor(() => expect(document.activeElement).toBe(field(DESCRIPTION)));
  expect(field(DESCRIPTION).value).toBe("Half a th");
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(document.activeElement).toBe(field(DESCRIPTION)));
  expect(field(DESCRIPTION).value).toBe("Half a th");
});

it("drops the edit when it was sent after the page was left, and says so when it wasn't", async () => {
  let answer = (_: Moved) => {};
  const later = () => new Promise<Moved>((resolve) => (answer = resolve));
  const { show, kept, onLate } = await open(STORY, later, later);
  const saveAndLeave = () => {
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    send();
    show(false);
  };
  key("i");
  write(DESCRIPTION, "New words");
  saveAndLeave();
  answer({ state: "changed", now: "Other words" });
  await waitFor(() => expect(onLate).toHaveBeenCalledOnce());
  expect(onLate.mock.calls[0]?.[0]).toContain("Someone changed the description. Nothing was sent");
  expect(kept.editing?.typed).toBe("New words");
  show(true);
  await screen.findByRole("textbox", { name: DESCRIPTION });
  saveAndLeave();
  answer({ state: "sent" });
  await waitFor(() => expect(kept.editing).toBeUndefined());
});

it("saves over a change to something else, and never over one to the text", async () => {
  const { sent, items } = await open(STORY, async () => ({ state: "changed", now: "Theirs" }));
  key("i");
  write(DESCRIPTION, "New words");
  items.read.mockResolvedValue({ ...STORY, rev: 24, state: "Active" });
  fireEvent.keyDown(window, { key: "r", ctrlKey: true });
  await screen.findByText("Active", { selector: "dd" });
  items.read.mockResolvedValue({ ...STORY, rev: 25, description: html("Theirs") });
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  send();
  await screen.findByText(
    "Someone changed the description. Nothing was sent, and what you wrote is still on the page.",
  );
  fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  send();
  expect(sent.map((s) => [s.rev, s.from])).toEqual([
    [24, STORY.description?.text],
    [24, STORY.description?.text],
  ]);
});

it("keeps what you wrote while the sheet's answer was on its way", async () => {
  let answer = (_: Moved) => {};
  const { show, kept } = await open(STORY, () => new Promise<Moved>((resolve) => (answer = resolve)));
  key("i");
  write(DESCRIPTION, "New words");
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  send();
  show(false);
  show(true);
  await screen.findByRole("textbox", { name: DESCRIPTION });
  write(DESCRIPTION, "Newer words");
  answer({ state: "sent" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(kept.editing?.typed).toBe("Newer words");
});

it("keeps what you wrote, and why it wasn't sent, when you turn out to have no right to write", async () => {
  const { items } = await open(STORY, async () => ({ state: "refused", error: "No", mayNot: "any", asks: [] }));
  key("i");
  write(DESCRIPTION, "New words");
  items.read.mockResolvedValue({ ...STORY, readOnly: "any" });
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  send();
  await screen.findByText("You can read, not change.");
  expect(screen.getByRole("dialog").textContent).toContain("may not change work items here");
  fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(field(DESCRIPTION).value).toBe("New words");
});

it("opens a text it can't keep whole in Azure DevOps instead", async () => {
  const table = html("<table><tr><td>Bank</td></tr></table>");
  await open({ ...STORY, description: table });
  const link = screen.getByRole<HTMLAnchorElement>("link", { name: /^Edit in Azure DevOps/ });
  expect(link.href).toBe(STORY.url);
  const opened = vi.fn((e: Event) => e.preventDefault());
  link.addEventListener("click", opened);
  key("i");
  expect(opened).toHaveBeenCalledOnce();
  expect(screen.queryByRole("textbox", { name: DESCRIPTION })).toBeNull();
});

it("starts a description where there is none, except on a bug, whose I edits what it has", async () => {
  await open({ ...STORY, description: null });
  key("i");
  expect(field(DESCRIPTION).value).toBe("");
  cleanup();
  await open({ ...STORY, type: "Bug", description: null, criteria: null });
  expect(screen.queryByRole("button", { name: /the description/ })).toBeNull();
  key("i");
  expect(field("The title of #9012").value).toBe("Retry card payments");
});

it("offers no edit to a sign-in that may only read", async () => {
  await open({ ...STORY, readOnly: "any" });
  expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
  expect(screen.queryByText("edit the text")).toBeNull();
});
