// @vitest-environment jsdom
// The sheets an issue on GitHub shares with a work item (plan GH11), in GitHub's words.
import type { Edit, Move, Moved, ReplyTo, Sent, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { createRef, useRef, useState } from "react";
import { type Editing, Editor, useEdits } from "../../../src/renderer/devops/item/Edit.js";
import { MoveMenu, useChangeSheet } from "../../../src/renderer/devops/item/Move.js";
import { type Draft, Reply } from "../../../src/renderer/devops/item/Reply.js";
import { issuePage } from "../../../src/renderer/example/issue-page.js";
import type { ItemsBridge } from "../../../src/shared/ipc.js";

afterEach(cleanup);

const ISSUE = issuePage(Date.now());

function Page({ items, issue }: { items: ItemsBridge; issue: WorkItemDetails }) {
  const root = useRef<HTMLElement>(null);
  const [draft, setDraft] = useState<Draft>();
  const [editing, setEditing] = useState<Editing | undefined>({ what: "description", item: issue, typed: "" });
  const nothing = { onChanged: () => undefined, onLate: () => undefined, onClosed: () => undefined };
  const moving = useChangeSheet({ items, ...nothing });
  const edits = useEdits({ editing, onEditing: setEditing, item: issue, items, ...nothing });
  return (
    <main ref={root}>
      <MoveMenu items={items} button={useRef(null)} load={async () => issue} onPick={moving.ask} onClosed={() => {}}>
        Move
      </MoveMenu>
      {moving.sheet}
      {edits?.editing && <Editor editing={edits.editing} edits={edits} />}
      {edits?.sheet}
      <Reply
        {...{ draft, items, root, ...nothing }}
        onDraft={setDraft}
        organization={issue.organization}
        id={issue.id}
        item={issue}
        comments={[]}
        onLeave={() => undefined}
      />
    </main>
  );
}

function show(issue: WorkItemDetails = ISSUE) {
  const comment = vi.fn(async (_: unknown, _reply: ReplyTo): Promise<Sent> => ({ state: "sent" }));
  const move = vi.fn(async (_: unknown, _move: Move): Promise<Moved> => ({ state: "sent" }));
  const edit = vi.fn(async (_: unknown, _edit: Edit): Promise<Moved> => ({ state: "sent" }));
  const items = {
    ...{ comment, move, edit, states: async () => ISSUE.goes, sprints: async () => [] },
    people: async () => [{ id: "kim-o", name: "kim-o" }],
    linkables: async () => [{ sign: "#", id: 12, title: "Copy a place", type: "Bug", project: "atlas" }],
  } as unknown as ItemsBridge;
  render(<Page {...{ items, issue }} />);
  return { comment, move, edit };
}
const press = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });

it("shows whom a comment tells and what it links as GitHub reads them, and sends the text alone", async () => {
  const { comment } = show();
  const text = "Thanks @tove and @jane_acme, see #12. Not `@param`, nor me@example.com.";
  type("Write to the team on #187", text);
  press(/^Post to #187/);
  const sheet = await screen.findByRole("dialog", { name: "Comment on example-labs/atlas #187" });
  await screen.findByText("Copy a place", { exact: false });
  expect(sheet.textContent).toContain("@tove and @jane_acme, who get a notification from GitHub");
  press(/^Send/);
  await waitFor(() => expect(comment).toHaveBeenCalledOnce());
  expect(comment.mock.calls[0]?.[1]).toMatchObject({ text, mentions: [] });
  expect(comment.mock.calls[0]?.[1]).not.toHaveProperty("links");
});

it("asks which issue it is a duplicate of before it can be sent", async () => {
  const { move } = show();
  press(/^Move/);
  fireEvent.click(await screen.findByRole("menuitem", { name: /^Duplicate/, hidden: true }));
  const sheet = await screen.findByRole("dialog", { name: "Move example-labs/atlas #187 to Duplicate" });
  expect(sheet.textContent).toContain("StatusIn progress to Duplicate");
  expect(sheet.textContent).toContain("One of its sub-issues isn't done: #189. It stays open.");
  const send = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Send 2 changes/ });
  expect(send().disabled).toBe(true);
  type("Duplicate of", "#12");
  fireEvent.click(send());
  await waitFor(() => expect(move).toHaveBeenCalledOnce());
  expect(move.mock.calls[0]?.[1]).toMatchObject({
    ...{ from: "In progress", to: "Duplicate", filled: [{ field: "GitHub.DuplicateOf", value: "#12" }] },
  });
});

it("writes an issue's first text as Markdown", async () => {
  const { edit } = show({ ...ISSUE, description: null });
  expect(screen.getByText(/GitHub keeps the old text/)).toBeTruthy();
  press(/^Markdown/);
  type("The description of #187", "**Paste** it");
  press(/^Save to #187/);
  await screen.findByRole("dialog", { name: "Edit example-labs/atlas #187's description" });
  press(/^Send 1 change/);
  await waitFor(() => expect(edit).toHaveBeenCalledOnce());
  expect(edit.mock.calls[0]?.[1]).toMatchObject({ what: "description", from: "", to: "**Paste** it", markdown: true });
});

it("writes a comment as Markdown also before the issue is read", async () => {
  const none = () => undefined;
  render(
    <Reply
      {...{ item: null, comments: [], organization: ISSUE.organization, id: ISSUE.id, items: {} as ItemsBridge }}
      draft={{ id: "1", text: "| a | b |\n| - | - |\n| 1 | 2 |" }}
      root={createRef()}
      {...{ onDraft: none, onLate: none, onChanged: none, onLeave: none }}
    />,
  );
  expect(await screen.findByRole("table")).toBeTruthy();
});
