// @vitest-environment jsdom
import type { Discussion, Inbox, InboxPull, NewComment, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { STEERED_FLAG } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Linked, type Links, SignedIn } from "../../../src/renderer/linked.js";
import { About, type AboutFrom, namedIn, stands } from "../../../src/renderer/needs-you/About.js";
import type { Listed } from "../../../src/renderer/needs-you/place.js";
import type { Entry } from "../../../src/shared/cards.js";

afterEach(cleanup);

const never = () => Promise.reject(new Error("nobody asked for this"));
const from = (over: Partial<AboutFrom>): AboutFrom => ({
  session: () => null,
  inbox: { state: "signed-out" },
  items: { known: async () => null, read: never, picture: never },
  pulls: { diff: never, lines: never },
  ...over,
});
const show = (item: Listed, over: Partial<AboutFrom>, back: string | null = null) =>
  render(<About item={item} back={back} sessionName={(id) => `Session ${id}`} from={from(over)} />);
const part = async (name: string) => {
  const heading = await screen.findByRole("heading", { level: 3, name });
  return heading.parentElement as HTMLElement;
};

const text = (content: string) => ({ type: "text" as const, content });
const edit = (id: string, path: string, before: string, after: string) => [
  {
    ...{ type: "tool-call" as const, id, name: "Edit", state: "input-complete" as const },
    arguments: JSON.stringify({ file_path: path, old_string: before, new_string: after }),
  },
  { type: "tool-result" as const, toolCallId: id, content: "Done", state: "complete" as const },
];
const conversation: UIMessage[] = [
  { id: "1", role: "user", parts: [text("Read the search first.")] },
  { id: "2", role: "assistant", parts: [...edit("e1", "/r/search.ts", "a", "a\nb"), text("It splits on spaces.")] },
  { id: "3", role: "user", parts: [text("Add a place search.")] },
  { id: "4", role: "assistant", parts: edit("e2", "/r/place.ts", "", "one") },
  { id: "5", role: "user", parts: [text("Let people paste coordinates.")], metadata: { [STEERED_FLAG]: true } },
  { id: "6", role: "assistant", parts: [text("Which **formats** count?")] },
];
const question: Listed = {
  ...{ sessionId: "1", since: 0 },
  card: { id: "q", kind: "question", questions: [] },
};

it("shows what led a session to its question: your last message, Claude's last words and every file changed", async () => {
  const snapshot = { messages: conversation };
  const client = { subscribe: () => () => undefined, getSnapshot: () => snapshot };
  const session = { info: { id: "1", cwd: "/Users/me/atlas" }, client } as unknown as ReturnType<AboutFrom["session"]>;
  show(question, { session: (id) => (id === "1" ? session : null) });
  expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Session 1");
  const led = await part("What led here");
  expect(led.textContent).toContain("You Let people paste coordinates.");
  expect(led.textContent).toContain("Which formats count?");
  expect(led.textContent).not.toContain("It splits on spaces.");
  const files = within(await part("Changed so far")).getAllByRole("listitem");
  expect(files.map((f) => f.textContent)).toEqual(["search.ts+1", "place.ts+1"]);
});

const said = (id: number, name: string, words: string) => ({
  ...{ id, author: { name }, created: "2026-12-29T10:00:00Z", edited: false },
  text: { format: "markdown" as const, text: words },
});
const mention = {
  ...{ organization: "shop", project: "Payments", id: 9012, type: "User Story", title: "Retry cards" },
  comments: [
    said(1, "Ivo P.", "The oldest."),
    said(2, "Jonas B.", "Can it be a setting?"),
    said(3, "Mira K.", "Yes."),
    said(4, "Ivo P.", "Texts are in the sheet."),
    said(5, "Anna L.", "Not in #9047 but in #9052, see #9052. This is #9012."),
    said(6, "Mira K.", "Written after."),
  ],
  comment: { id: 5, author: { name: "Anna L." }, text: "", created: "2026-12-29T10:00:00Z" },
} as unknown as Discussion;
const mentioned: Listed = { card: { id: "m", kind: "mention" }, since: 0, mention };
const item = (id: number, title: string) =>
  ({
    ...{ organization: "shop", id, title, state: "Active", assigned: { name: "Sam N.", you: true } },
    description: { format: "html", text: "<p>Try the card <b>again</b>.</p>" },
  }) as WorkItemDetails;

it("shows the item a mention is on, what was said before it, and the items it names", async () => {
  const read = vi.fn(async ({ id }: { id: number }) => {
    if (id === 9047) throw new Error("no access");
    return item(id, `Item ${id}`);
  });
  show(mentioned, { items: { known: async () => null, read, picture: never } });
  await waitFor(() => expect(screen.getByText("User Story · Active · you")).toBeTruthy());
  expect((await part("What it says")).textContent).toContain("Try the card again.");
  const before = within(await part("Said before · the last 3 of 4")).getAllByRole("listitem");
  expect(before.map((li) => li.querySelector("b")?.textContent)).toEqual(["Jonas B.", "Mira K.", "Ivo P."]);
  const named = await part("Named here");
  await waitFor(() => expect(named.textContent).toContain("Item 9052"));
  expect(
    within(named)
      .getAllByRole("listitem")
      .map((li) => li.textContent),
  ).toEqual(["#9047 Couldn't read it: no access", "#9052 Item 9052"]);
});

it("reads nothing of an entry you only pass", async () => {
  vi.useFakeTimers();
  const read = vi.fn(async () => item(9012, "Retry cards"));
  const { unmount } = show(mentioned, { items: { known: async () => null, read, picture: never } });
  await vi.advanceTimersByTimeAsync(200);
  unmount();
  await vi.advanceTimersByTimeAsync(1000);
  expect(read).not.toHaveBeenCalled();
  vi.useRealTimers();
});

it("opens a number it names, and gives that link the focus when you come back, unless the entry has it itself", async () => {
  const address = (id: number) => `https://dev.azure.com/shop/_workitems/edit/${id}`;
  const links = { addressOf: ({ id }: { id: number }) => address(id), onItem: vi.fn(), toPull: () => null };
  const described = {
    ...item(9012, "Retry cards"),
    description: { format: "markdown" as const, text: "After #8801." },
  };
  const items = { known: async () => null, read: async () => described, picture: never };
  const at = (back: string | null) => (
    <SignedIn value={["shop"]}>
      <Linked value={links as unknown as Links}>
        <About item={mentioned} back={back} sessionName={String} from={from({ items })} />
      </Linked>
    </SignedIn>
  );
  const { unmount } = render(at(address(9052)));
  const named = within(await part("Named here")).getByRole("link", { name: "#9052" });
  expect(document.activeElement).toBe(document.body);
  fireEvent.click(named);
  expect(links.onItem).toHaveBeenCalledWith({ organization: "shop", id: 9052, title: "" }, undefined, address(9052));
  unmount();
  render(at(address(8801)));
  const said = await screen.findByRole("link", { name: "#8801" });
  await waitFor(() => expect(document.activeElement).toBe(said));
});

const pull = {
  ...{ organization: "shop", repositoryId: "r1", repository: "shop-api", id: 1507, title: "Show why", head: "abc" },
  ...{ source: "reasons", target: "main", conflicts: false },
  reviewers: [
    { id: "a", vote: 10 },
    { id: "b", vote: 0 },
  ],
  checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
  comments: { open: 5, yours: { answered: 0, all: 0 } },
} as unknown as InboxPull;
const inbox = { state: "synced", pulls: [pull] } as unknown as Inbox;
const comment = (path: string | null, line: number | null, more: Partial<NewComment> = {}): NewComment => ({
  ...{
    organization: "shop",
    repositoryId: "r1",
    pull: 1507,
    title: "Show why",
    thread: 1,
    comment: 1,
    author: "Jonas B.",
  },
  ...{ text: "Why?", path, line, published: "2026-12-29T10:00:00Z" },
  ...more,
});
const diff: FileDiff = {
  ...{ path: "src/a.ts", status: "modified", binary: false, added: 1, removed: 1, blob: "b1" },
  hunks: [
    {
      ...{ oldStart: 10, oldLines: 4, newStart: 10, newLines: 4, section: "" },
      lines: [
        { kind: "context", text: "ten", old: 10, new: 10 },
        { kind: "del", text: "was eleven", old: 11 },
        { kind: "add", text: "eleven", new: 11 },
        { kind: "context", text: "twelve", old: 12, new: 12 },
        { kind: "context", text: "thirteen", old: 13, new: 13 },
      ],
    },
  ],
};
const commented = (first: NewComment, ...more: NewComment[]): Listed => ({
  ...{ card: { id: "c", kind: "comments" }, since: 0 },
  comments: [first, ...more],
});
const linesIn = (figure: HTMLElement) =>
  [...figure.children].map(
    (l) => `${l.hasAttribute("data-it") ? ">" : ""}${[...l.children].map((c) => c.textContent).join(" ")}`,
  );

it("shows the lines each comment is on: from the changes, as they were for a removed one, or from the whole file", async () => {
  const pulls = { diff: async () => [diff], lines: async () => ["one", "two", "three", "four", "five"] };
  const entry = commented(
    comment("src/a.ts", 11),
    comment("src/a.ts", 11, { thread: 2 }),
    comment("src/a.ts", 11, { thread: 3, removed: true }),
    comment("src/a.ts", 1, { thread: 4 }),
    comment("src/gone.ts", 7, { thread: 5 }),
    comment("src/a.ts", 200, { thread: 7, removed: true }),
    comment(null, null, { thread: 6 }),
  );
  show(entry, { inbox, pulls });
  await part("a.ts, line 11");
  expect(screen.getAllByRole("figure").map(linesIn)).toEqual([
    ["10 ten", ">11 eleven", "12 twelve", "13 thirteen"],
    ["10 ten", ">11 was eleven", "12 twelve", "13 thirteen"],
    [">1 one", "2 two", "3 three"],
  ]);
  expect((await part("gone.ts, line 7")).textContent).toContain("isn't in the pull request's changes any more");
  expect((await part("a.ts, line 200, removed")).textContent).toContain("don't show this line of the file as it was");
  expect((await part("Where it stands")).textContent).toContain(
    "1 of 2 reviewers approved · checks passed · 5 threads open",
  );
});

it("still shows the lines it has when one file can't be read", async () => {
  const pulls = { diff: async () => [diff], lines: async () => Promise.reject(new Error("offline")) };
  show(commented(comment("src/a.ts", 11), comment("src/a.ts", 1, { thread: 2 })), { inbox, pulls });
  expect((await part("a.ts, line 1")).textContent).toContain("Couldn't read the line: offline");
  expect(screen.getAllByRole("figure")).toHaveLength(1);
});

const onGitHub = {
  ...{ ...pull, organization: "example-labs", repository: "atlas", repositoryId: "github:7" },
  ...{ id: 214, title: "Cache the tiles" },
};
const itsInbox = { state: "synced", pulls: [onGitHub] } as unknown as Inbox;
const on = (over: Partial<Discussion>): Listed => ({
  ...{ card: { id: "m", kind: "mention" }, since: 0 },
  mention: { ...mention, organization: "example-labs/atlas", ...over } as Discussion,
});
const itsPull = {
  pull: true as const,
  repositoryId: "github:7",
  id: 214,
  type: "Pull request",
  title: "Cache the tiles",
};

it("shows a pull request on GitHub that a mention or a failed build is on", async () => {
  const { unmount } = show(on(itsPull), { inbox: itsInbox });
  expect(await part("Where it stands")).toBeTruthy();
  expect(await part("Said before · the last 3 of 4")).toBeTruthy();
  unmount();
  const build = { organization: "example-labs/atlas", repositoryId: "github:7", pull: 214 };
  show({ card: { id: "b", kind: "build" }, since: 0, build } as unknown as Listed, { inbox: itsInbox });
  expect(await part("Where it stands")).toBeTruthy();
});

it("shows what was said before a mention on a pull request that isn't in the inbox", async () => {
  show(on({ ...itsPull, id: 215 }), { inbox: itsInbox });
  expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("#215 Cache the tiles");
  expect(await part("Said before · the last 3 of 4")).toBeTruthy();
});

it("names a pull request by its number on a GitHub issue", async () => {
  const comments = [said(5, "Anna L.", "Fixed by #214, not #215.")];
  const items = { known: async () => null, read: async () => Promise.reject(new Error("no issue")), picture: never };
  show(on({ comments }), { inbox: itsInbox, items });
  const named = within(await part("Named here")).getAllByRole("listitem");
  await waitFor(() =>
    expect(named.map((li) => li.textContent)).toEqual([
      "#214 Cache the tiles",
      "#215 Couldn't read it as an issue: no issue",
    ]),
  );
});

it.each([
  ["markdown", "See #12.\n```\nretry #3 failed\n```\nand `#4`"],
  ["html", "<p>See #12.</p><pre><code>retry #3 failed</code></pre><p>and <code>#4</code></p>"],
] as const)("takes no number out of the code in %s", (format, words) => {
  expect(namedIn({ format, text: words }, { id: 1 })).toEqual([12]);
});

it("says why it couldn't read the lines", async () => {
  const pulls = { diff: async () => Promise.reject(new Error("offline")), lines: never };
  show(commented(comment("src/a.ts", 11)), { inbox, pulls });
  expect(await screen.findByText("Couldn't read the lines they are on: offline")).toBeTruthy();
  expect(await part("Where it stands")).toBeTruthy();
});

it.each<[string, Partial<InboxPull>, string]>([
  ["nobody asked", { reviewers: [], checks: { error: "x" } }, "Nobody is asked to review · 5 threads open"],
  [
    "a conflict",
    { conflicts: true, comments: { error: "x" } },
    "1 of 2 reviewers approved · checks passed · conflicts with its target",
  ],
])("says how a pull request stands with %s", (_, over, words) => {
  expect(stands({ ...pull, ...over })).toBe(words);
});

it("has nothing for an entry whose pull request or session it doesn't have", () => {
  const { container } = show(commented(comment(null, null)), {});
  expect(container.textContent).toBe("");
  const push: Entry = {
    card: { id: "p", kind: "push" },
    since: null,
    push: { sessionId: "9", name: "x", push: { iteration: 2, answered: 1, threads: 1, by: null, at: null } },
  };
  expect(show(push, {}).container.textContent).toBe("");
});
