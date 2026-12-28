// @vitest-environment jsdom
import type { Edit, Moved, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { Editing } from "../../../src/renderer/devops/item/Edit.js";
import { WorkItemPage } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { Claude } from "../../../src/renderer/devops/with-claude.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { ONLINE } from "./no-outbox.js";
import { html, details as itemOf } from "./work-item-details.js";
import { writingField } from "./writing.js";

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
        {...ONLINE}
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
      people: vi.fn(async () => []),
      linkables: vi.fn(async () => []),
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
const field = writingField;
const write = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const send = () => fireEvent.click(screen.getByRole("button", { name: /^Send 1 change/ }));
const DESCRIPTION = "The description of #9012";

it("edits the description on I, shows how it was and will be, and sends it only from the sheet", async () => {
  const { sent, items } = await open(STORY, async () => ({ state: "sent" }));
  key("i");
  expect(field(DESCRIPTION)).toBe(document.activeElement);
  expect(field(DESCRIPTION).value).toBe("Try the card **again**.");
  write(DESCRIPTION, "Try the card **again**.\n- At most three times");
  fireEvent.keyDown(field(DESCRIPTION), { key: "Enter", ctrlKey: true });
  const sheet = await screen.findByRole("dialog", { name: "Edit Payments #9012's description" });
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

it("shows the text as markdown, and as it will look, on the changed key too", async () => {
  bindKeys({ "write.markdown": "Mod+Shift+U" });
  await open(STORY);
  key("i");
  const pressNew = () =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "U", ctrlKey: true, shiftKey: true });
  const picked = () => screen.getByRole("group", { name: "How the text shows" }).querySelector("[aria-pressed=true]");
  await waitFor(() => expect(document.querySelector(".kd-prose.ProseMirror")).toBeTruthy());
  expect(screen.getByText("Ctrl⇧U")).toBeTruthy();
  pressNew();
  expect(picked()?.textContent).toBe("Markdown");
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "/", ctrlKey: true });
  expect(picked()?.textContent).toBe("Markdown");
  pressNew();
  expect(picked()?.textContent).toBe("Preview");
});

it("keeps what a text links and whom it names, and sends them as Azure DevOps has them", async () => {
  const item = '<a href="https://dev.azure.com/shop/_workitems/edit/12" data-vss-mention="version:1.0">#12</a>';
  const { sent } = await open({ ...STORY, description: html(`<div>After ${item}</div>`) });
  key("i");
  expect(field(DESCRIPTION).value).toBe("After #12");
  await waitFor(() => expect(document.querySelector(".kd-prose-named")?.textContent).toBe("#12"));
  write(DESCRIPTION, "Right after #12");
  fireEvent.keyDown(field(DESCRIPTION), { key: "Enter", ctrlKey: true });
  await screen.findByRole("dialog");
  send();
  expect(sent).toMatchObject([{ from: `<div>After ${item}</div>`, to: `<div>Right after ${item}</div>` }]);
});

it("keeps whom a Markdown text names, which shows no name", async () => {
  const kept = "Ask @<0A1B2C3D-0000-4000-8000-00000000000A>";
  const { sent } = await open({ ...STORY, description: { format: "markdown", text: "Ask @someone", kept } });
  key("i");
  write(DESCRIPTION, "Ask @someone first");
  fireEvent.keyDown(field(DESCRIPTION), { key: "Enter", ctrlKey: true });
  const sheet = await screen.findByRole("dialog");
  expect([...sheet.querySelectorAll("dd")].slice(1, 3).map((d) => d.textContent)).toEqual([
    "Ask @someone",
    "Ask @someone first",
  ]);
  send();
  expect(sent).toMatchObject([{ from: kept, to: `${kept} first`, markdown: true }]);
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

it("saves over a change to something else, and follows a text you haven't touched", async () => {
  const { sent, items } = await open(STORY);
  key("i");
  items.read.mockResolvedValue({ ...STORY, rev: 24, state: "Active", description: html("Try later.") });
  fireEvent.keyDown(window, { key: "r", ctrlKey: true });
  await screen.findByText("Active", { selector: "dd" });
  expect(field(DESCRIPTION).value).toBe("Try later.");
  write(DESCRIPTION, "Try later today.");
  items.read.mockResolvedValue({ ...STORY, rev: 25, state: "New", description: html("Try later.") });
  fireEvent.keyDown(window, { key: "r", ctrlKey: true });
  await screen.findByText("New", { selector: "dd" });
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  send();
  expect(sent[0]).toMatchObject({ rev: 25, from: "Try later.", to: "<div>Try later today.</div>" });
});

describe("a text that changed while you wrote", () => {
  const THEIRS = { ...STORY, rev: 24, description: html("Try the card at most three times before we give up.") };
  /** You saved other words, and Azure DevOps has theirs by then. */
  async function conflict(theirs: WorkItemDetails = THEIRS) {
    const page = await open(
      { ...STORY, description: html("Try the card again before we give up.") },
      async () => ({ state: "changed", now: theirs.description?.text ?? "" }),
      async () => ({ state: "sent" }),
    );
    key("i");
    write(DESCRIPTION, "Try the card for three days before we give up.");
    page.items.read.mockResolvedValue(theirs);
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    send();
    const card = await screen.findByRole("region", { name: "It changed while you wrote" });
    return { ...page, card };
  }
  const press = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));

  it("shows both with what differs marked, and keeps theirs on ↵", async () => {
    const { card, kept, sent } = await conflict();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect([...card.querySelectorAll("strong")].map((s) => s.textContent)).toEqual(["for", "days", "at most", "times"]);
    expect(card.textContent).toContain("Try the card at most three times before we give up.");
    // On another button it is that button's.
    screen.getByRole("button", { name: /^Save mine/ }).focus();
    key("Enter");
    expect(kept.editing).toBeDefined();
    screen.getByRole("button", { name: /^Save mine/ }).blur();
    key("Enter");
    expect(kept.editing).toBeUndefined();
    expect(screen.queryByRole("region", { name: "It changed while you wrote" })).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it("puts both in the field on I, and saves over theirs what you make of them", async () => {
    const { sent } = await conflict();
    key("i");
    expect(field(DESCRIPTION).value).toBe("Try the card at most three times for three days before we give up.");
    write(DESCRIPTION, "Try the card three times in three days before we give up.");
    press(/^Save/);
    send();
    expect(sent[1]).toMatchObject({ rev: 24, from: THEIRS.description.text });
    await waitFor(() => expect(screen.queryByRole("textbox", { name: DESCRIPTION })).toBeNull());
  });

  it("saves yours over theirs only from the sheet, which shows both", async () => {
    const { sent, kept } = await conflict();
    press(/^Save mine over it/);
    const sheet = await screen.findByRole("dialog", { name: "Edit Payments #9012's description" });
    expect(sheet.textContent).toContain(THEIRS.description.text);
    expect(sent).toHaveLength(1);
    send();
    expect(sent[1]).toMatchObject({
      ...{ rev: 24, from: THEIRS.description.text },
      to: "<div>Try the card for three days before we give up.</div>",
    });
    await waitFor(() => expect(kept.editing).toBeUndefined());
  });

  it("leaves you the field until you save, when a read finds it changed", async () => {
    const { items, sent } = await open(STORY);
    key("i");
    write(DESCRIPTION, "Half a th");
    items.read.mockResolvedValue({ ...THEIRS, state: "Active" });
    fireEvent.keyDown(window, { key: "r", ctrlKey: true });
    await screen.findByText("Active", { selector: "dd" });
    expect(field(DESCRIPTION)).toBe(document.activeElement);
    write(DESCRIPTION, "Half a thought");
    press(/^Save/);
    await screen.findByRole("region", { name: "It changed while you wrote" });
    expect(sent).toEqual([]);
  });

  it("says that nothing was sent when theirs can't be read", async () => {
    const { items } = await open(STORY, async () => ({ state: "changed", now: "Theirs" }));
    key("i");
    write(DESCRIPTION, "New words");
    items.read.mockRejectedValue(new Error("offline"));
    press(/^Save/);
    send();
    await screen.findByText("The description changed in Azure DevOps, so nothing was sent.");
    expect(field(DESCRIPTION).value).toBe("New words");
  });

  it("is none when only the markup is new, or when you wrote nothing", async () => {
    const { items } = await open(STORY);
    key("i");
    items.read.mockResolvedValue({ ...STORY, state: "Active", description: html("Try the card <b>again</b>.") });
    write(DESCRIPTION, "New words");
    fireEvent.keyDown(window, { key: "r", ctrlKey: true });
    await screen.findByText("Active", { selector: "dd" });
    press(/^Save/);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    cleanup();
    const table = await open(STORY);
    key("i");
    table.items.read.mockResolvedValue({ ...STORY, description: html("<table><tr><td>Bank</td></tr></table>") });
    fireEvent.keyDown(window, { key: "r", ctrlKey: true });
    await screen.findByText("Bank");
    expect(screen.queryByRole("textbox", { name: DESCRIPTION })).toBeNull();
    expect(screen.getByRole("link", { name: /^Edit in Azure DevOps/ })).toBeTruthy();
  });

  it("shows the words of a text it can't edit, and doesn't offer to edit both", async () => {
    const { card } = await conflict({ ...THEIRS, description: html("<table><tr><td>Bank</td></tr></table>") });
    expect(card.textContent).toContain("Bank");
    expect(screen.queryByRole("button", { name: /^Edit both/ })).toBeNull();
  });

  it("keeps the links of both when both are edited together, but not two people who show alike", async () => {
    const link = (id: number) =>
      `<a href="https://dev.azure.com/shop/_workitems/edit/${id}" data-vss-mention="version:1.0">#${id}</a>`;
    const meet = async (was: WorkItemDetails["description"], mine: string, now: WorkItemDetails["description"]) => {
      const page = await open(
        { ...STORY, description: was },
        async () => ({ state: "changed", now: "" }),
        async () => ({ state: "sent" }),
      );
      key("i");
      write(DESCRIPTION, mine);
      page.items.read.mockResolvedValue({ ...STORY, rev: 24, description: now });
      fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
      send();
      await screen.findByRole("region", { name: "It changed while you wrote" });
      return page;
    };
    const { sent } = await meet(
      html(`<div>After ${link(12)}</div>`),
      "Right after #12",
      html(`<div>${link(13)}</div>`),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Edit both/ }));
    write(DESCRIPTION, "Right after #12 and #13");
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    send();
    expect(sent[1]).toMatchObject({ to: `<div>Right after ${link(12)} and ${link(13)}</div>` });
    cleanup();
    const names = (id: string, said: string) => {
      const kept = `${said} @<${id}2C3D4E-0000-4000-8000-00000000000A>`;
      return { format: "markdown" as const, text: `${said} @someone`, kept };
    };
    await meet(names("0A", "Ask"), "Ask @someone today", names("0B", "Ping"));
    expect(screen.queryByRole("button", { name: /^Edit both/ })).toBeNull();
  });

  it("is edited with the changed key, and so is a text in Azure DevOps", async () => {
    await conflict();
    bindKeys({ "devops.edit": "%" });
    expect(screen.getByRole("button", { name: /^Edit both/ }).textContent).toBe("Edit both together%");
    key("i");
    expect(screen.queryByRole("textbox", { name: DESCRIPTION })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "%", shiftKey: true });
    expect(field(DESCRIPTION)).toBe(document.activeElement);
    cleanup();
    await open({ ...STORY, description: html("<table><tr><td>Bank</td></tr></table>") });
    expect(screen.getByRole("link", { name: /^Edit in Azure DevOps/ }).textContent).toBe("Edit in Azure DevOps ↗%");
    expect(screen.getByText("It has a table, which can’t be edited here.")).toBeTruthy();
  });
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

it("cancels the edit on Esc from Save or Cancel without leaving the item", async () => {
  const { onBack } = await open(STORY);
  key("i");
  const cancel = screen.getByRole("button", { name: /^Cancel/ });
  cancel.focus();
  fireEvent.keyDown(cancel, { key: "Escape" });
  expect(screen.queryByRole("textbox", { name: DESCRIPTION })).toBeNull();
  expect(onBack).not.toHaveBeenCalled();
});
