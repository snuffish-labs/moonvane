/** @vitest-environment jsdom */
// Writing in an item's discussion (plan DO11): what the sheet shows is what is sent, and nothing goes without it.

import type {
  LinkAsk,
  Linkable,
  ReplyTo,
  Sent,
  Teammate,
  Waits,
  WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { Draft } from "../../../src/renderer/devops/item/Reply.js";
import { WorkItemPage } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { Claude } from "../../../src/renderer/devops/with-claude.js";
import { ONLINE } from "./no-outbox.js";
import { writingField } from "./writing.js";

afterEach(cleanup);

const NOW = Date.parse("2026-12-22T12:00:00Z");
const ANNA = { name: "Anna L.", id: "00000000-0000-4000-8000-000000000008" };
const JOHANNA = { name: "Johanna Ek", id: "00000000-0000-4000-8000-000000000012" };
/** Another account of the same name as someone on the item. */
const OTHER_ANNA = { name: "Anna L.", id: "00000000-0000-4000-8000-000000000013" };

const LINKABLES: Linkable[] = [
  { sign: "#", id: 9052, title: "Webhook writes to the log", type: "Bug", project: "Payments" },
  { sign: "!", id: 1493, title: "Retry declined cards", project: "Shop", repositoryId: "r1" },
];

const ITEM: WorkItemDetails = {
  organization: "shop",
  id: 9012,
  type: "User Story",
  title: "Retry card payments",
  state: "Active",
  category: "inProgress",
  assigned: null,
  project: "Payments",
  rev: 3,
  sprint: "Payments",
  createdBy: { name: "Sam", you: true },
  description: null,
  criteria: null,
  steps: null,
  severity: null,
  foundIn: null,
  remaining: null,
  related: { parent: null, children: [] },
  comments: [
    { id: 1, author: ANNA, text: { format: "html", text: "Which?" }, created: "2026-12-22T10:00:00Z", edited: false },
  ],
  branches: [],
  pulls: [],
  morePulls: 0,
  failed: null,
  attachments: [],
  url: "https://dev.azure.com/shop/Payments/_workitems/edit/9012",
};

/** The page as the window shows it, which keeps the draft. */
function Page(
  props: Pick<ComponentProps<typeof WorkItemPage>, "items" | "onBack" | "onSettings"> & {
    onLate: (why: string) => void;
  },
) {
  const { onLate, ...rest } = props;
  const [draft, setDraft] = useState<Draft>();
  return (
    <WorkItemPage
      {...ONLINE}
      {...rest}
      item={ITEM}
      from="My work"
      now={NOW}
      onOpen={vi.fn()}
      drafting={{ draft, onDraft: setDraft, onLate }}
      editing={undefined}
      onEditing={vi.fn()}
    />
  );
}

/** The page. `answers` are what Azure DevOps says to each Send, in turn. */
async function open(...answers: (() => Promise<Sent | Waits>)[]) {
  const sent: ReplyTo[] = [];
  let item = ITEM;
  const read = vi.fn(async () => item);
  const comment = vi.fn((_: unknown, reply: ReplyTo) => {
    sent.push(reply);
    return answers[sent.length - 1]?.() ?? new Promise<Sent | Waits>(() => {});
  });
  const onBack = vi.fn();
  const people = vi.fn(async (): Promise<Teammate[]> => [JOHANNA, OTHER_ANNA]);
  const linkables = vi.fn(async (_: unknown, { sign, query }: LinkAsk) =>
    LINKABLES.filter((one) => one.sign === sign && String(one.id) === query),
  );
  const onLate = vi.fn();
  const onSettings = vi.fn();
  const items = {
    known: async () => null,
    read,
    start: vi.fn(),
    organizations: vi.fn(),
    picture: vi.fn(),
    comment,
    check: vi.fn(),
    history: vi.fn(),
    split: vi.fn(),
    teammates: vi.fn(),
    people,
    linkables,
    createTasks: vi.fn(),
    states: vi.fn(),
    sprints: vi.fn(),
    move: vi.fn(),
    draft: vi.fn(),
    sumUp: vi.fn(),
    edit: vi.fn(),
    link: vi.fn(),
  };
  const { unmount } = render(
    <Claude value={{ sessions: [], onStart: vi.fn(), onSession: vi.fn() }}>
      <Page {...{ items, onBack, onSettings, onLate }} />
    </Claude>,
  );
  await screen.findByText("Which?");
  return {
    sent,
    read,
    people,
    linkables,
    onBack,
    onLate,
    onSettings,
    unmount,
    becomes: (next: WorkItemDetails) => (item = next),
  };
}

const field = writingField;
const write = (text: string) => fireEvent.change(field(), { target: { value: text } });
const postKey = (on: Element, over = {}) => fireEvent.keyDown(on, { key: "Enter", ctrlKey: true, ...over });
const sheet = () => screen.findByRole("dialog", { name: "Comment on Payments #9012" });
const alert = async () => (await screen.findByRole("alert")).textContent;

it("shows all of the comment and who gets an email, and sends only that, on Send", async () => {
  const { sent, read } = await open(async () => ({ state: "sent" }));
  fireEvent.keyDown(document.body, { key: "r" });
  expect(document.activeElement).toBe(screen.getByRole("textbox"));
  write("  @Anna L. in the customer's.\nYes ");
  postKey(field());
  const facts = [...(await sheet()).querySelectorAll("dd")].map((d) => d.textContent);
  expect(facts).toEqual([
    "#9012 Retry card payments",
    // Each line stands apart, as Azure DevOps will show it.
    "@Anna L. in the customer's.Yes",
    "@Anna L., who gets an email from Azure DevOps",
  ]);
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
  expect(sent).toEqual([
    { draft: expect.any(String), text: "@Anna L. in the customer's.\nYes", mentions: [{ ...ANNA, at: 0 }] },
  ]);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // The field is one line again, in an effect that can run after the sheet has gone.
  await waitFor(() => expect(document.querySelector(".kd-prose-rest > textarea")).toBe(field()));
  expect(field().value).toBe("");
  // The discussion is read again, with the comment.
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
});

it("sends nothing when the keys that opened the sheet are held down, or when it is closed", async () => {
  const { sent } = await open();
  write("Yes");
  postKey(field());
  postKey(await sheet(), { repeat: true });
  expect((await sheet()).textContent).toContain("MentionsNobody");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sent).toEqual([]);
  expect(field().value).toBe("Yes");
});

it("is done with a comment that waits while you are offline", async () => {
  await open(async () => ({ state: "waits" }));
  write("Yes");
  postKey(field());
  postKey(await sheet());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(field().value).toBe("");
});

it("tries the same comment again when no answer came, and keeps its text", async () => {
  const unsure: Sent = { state: "unsure", error: "MoonVane can't reach Azure DevOps", before: { tries: [], after: 1 } };
  const { sent } = await open(
    async () => unsure,
    async () => ({ state: "sent" }),
  );
  write("Yes");
  postKey(field());
  postKey(await sheet());
  expect(await alert()).toContain("it may have arrived");
  expect(field().value).toBe("Yes");
  fireEvent.click(screen.getByRole("button", { name: /^Try again/ }));
  expect(sent[1]?.draft).toBe(sent[0]?.draft);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("takes the next one for a new comment once an earlier try turned out to have arrived", async () => {
  const { sent } = await open(async () => ({ state: "arrived" }));
  write("Yes, both");
  postKey(field());
  postKey(await sheet());
  expect(await alert()).toContain("had arrived after all");
  expect(screen.queryByRole("button", { name: /^(Send|Try again)/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(field().value).toBe("Yes, both");
  postKey(field());
  postKey(await sheet());
  expect(sent).toHaveLength(2);
  expect(sent[1]?.draft).not.toBe(sent[0]?.draft);
});

it("turns replies off and says why when you may only read", async () => {
  const { becomes, onSettings } = await open(async () => ({ state: "refused", error: "answered 401", mayNot: "any" }));
  write("Yes");
  becomes({ ...ITEM, readOnly: "any" });
  postKey(field());
  postKey(await sheet());
  expect(await alert()).toContain("doesn't let this sign-in change work items");
  fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
  await waitFor(() => expect(field().disabled).toBe(true));
  expect(screen.getByRole("status").textContent).toContain("You can read, not change.");
  fireEvent.click(screen.getByRole("button", { name: "See what is missing" }));
  expect(onSettings).toHaveBeenCalled();
});

it("says so in the window when the sheet is gone by the time it fails", async () => {
  let fail = (_: Error) => {};
  const { onLate, unmount } = await open(() => new Promise((_, reject) => (fail = reject)));
  write("Yes");
  postKey(field());
  postKey(await sheet());
  unmount();
  fail(new Error("answered 500"));
  await waitFor(() =>
    expect(onLate).toHaveBeenCalledWith("Your comment on Payments #9012: This wasn't sent. answered 500"),
  );
});

it("doesn't offer Settings when a new token wouldn't help", async () => {
  const { becomes } = await open(async () => ({ state: "refused", error: "answered 403", mayNot: "item" }));
  write("Yes");
  becomes({ ...ITEM, readOnly: "item" });
  postKey(field());
  postKey(await sheet());
  expect((await screen.findByRole("status", { hidden: true })).textContent).toContain(
    "Your permissions in its project",
  );
  expect(screen.queryByRole("button", { name: "See what is missing", hidden: true })).toBeNull();
});

it("reads the item again when a comment couldn't be sent, so that Try again can", async () => {
  const { read } = await open(() => Promise.reject(new Error("#9012 has to be read again first")));
  write("Yes");
  postKey(field());
  postKey(await sheet());
  expect(await alert()).toContain("has to be read again first");
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
});

it("leaves Esc and ⌘↵ to an input method while it suggests", async () => {
  await open();
  field().focus();
  write("Yes");
  fireEvent.keyDown(field(), { key: "Escape", isComposing: true });
  expect(document.activeElement).toBe(screen.getByRole("textbox"));
  postKey(field(), { isComposing: true });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("leaves the field on Esc before the page, with the text kept", async () => {
  const { onBack } = await open();
  field().focus();
  write("Yes");
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(document.activeElement).not.toBe(screen.getByRole("textbox"));
  expect(onBack).not.toHaveBeenCalled();
  fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
  expect(onBack).toHaveBeenCalledOnce();
  expect(field().value).toBe("Yes");
});

it("asks for the team only once you type @, and sends nothing until it is read", async () => {
  const { sent, people } = await open();
  let answer = (_: Teammate[]) => {};
  people.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  write("Hi");
  expect(people).not.toHaveBeenCalled();
  write("Yes, @Johanna Ek");
  postKey(field());
  postKey(await sheet());
  expect(sent).toEqual([]);
  expect((await sheet()).textContent).toContain("Reading who is in the team…");
  answer([JOHANNA]);
  await screen.findByText("@Johanna Ek", { selector: "dd > b" });
  postKey(await sheet());
  expect(sent[0]?.mentions).toEqual([{ ...JOHANNA, at: 5 }]);
  expect(people).toHaveBeenCalledOnce();
});

it("names only people on the item when the team can't be read, and says so", async () => {
  const { people } = await open();
  people.mockRejectedValue(new Error("Azure DevOps answered 503"));
  write("@anna l. and @Johanna Ek");
  await screen.findByText(/^Only people on the item can be named, since the team couldn't be read/);
  postKey(field());
  const dialog = await sheet();
  await waitFor(() =>
    expect(dialog.textContent).toContain(
      "@anna l., who gets an email from Azure DevOps. Only people on the item can be named, since the team couldn't be read: Azure DevOps answered 503",
    ),
  );
});

it("links the items and pull requests its numbers mean, and says what each is before it is sent", async () => {
  const { sent } = await open();
  write("#9052 is fixed in !1493, not in #77. See !1493");
  postKey(field());
  const dialog = await sheet();
  // Until they are read, the sheet can't show all that is sent.
  postKey(dialog);
  expect(sent).toEqual([]);
  await screen.findByText("Webhook writes to the log");
  const links = [...dialog.querySelectorAll("dd")].at(-1);
  expect([...(links?.children ?? [])].map((line) => line.textContent)).toEqual([
    "#9052 Webhook writes to the log",
    "!1493 Retry declined cards",
    "#77 isn't an item here, so it stays text",
  ]);
  postKey(dialog);
  const pull = { sign: "!", id: 1493, project: "Shop", repositoryId: "r1" };
  expect(sent[0]?.links).toEqual([
    { sign: "#", id: 9052, project: "Payments", at: 0 },
    { ...pull, at: 18 },
    { ...pull, at: 41 },
  ]);
});

it("sends a number it couldn't read as text, and says why", async () => {
  const { sent, linkables } = await open();
  linkables.mockRejectedValue(new Error("Azure DevOps answered 503"));
  write("See #9052");
  postKey(field());
  await screen.findByText("#9052 couldn't be read, so it stays text: Azure DevOps answered 503");
  postKey(await sheet());
  expect(sent).toEqual([{ draft: expect.any(String), text: "See #9052", mentions: [] }]);
});

it("means who is on the item by a name that someone else in the team has too", async () => {
  const { sent } = await open();
  write("@Anna L.");
  postKey(field());
  await screen.findByText("@Anna L.", { selector: "dd > b" });
  postKey(await sheet());
  expect(sent[0]?.mentions).toEqual([{ ...ANNA, at: 0 }]);
});
