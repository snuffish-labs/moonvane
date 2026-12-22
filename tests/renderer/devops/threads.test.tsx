// @vitest-environment jsdom

import type { Discussion, Discussions, ItemComment, Work, WorkTrouble } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import type { OpenItem } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { DEVOPS_START } from "../../../src/renderer/devops/place.js";
import { dayOf, threadWords } from "../../../src/renderer/devops/threads/words.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

const NOW = Date.parse("2026-12-22T12:00:00Z");
const HOUR = 60 * 60_000;
const anna = { name: "Anna L." };
const you = { name: "Sam N.", you: true as const };

const comment = (id: number, author: ItemComment["author"], text: string, hours: number): ItemComment => ({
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
    mention: waits === "you" ? "old" : null,
  };
};

const ALL = [
  discussion(1, "you", [comment(1, you, "Done", 30), comment(2, anna, "In which language?", 2)]),
  discussion(2, "nobody", [comment(1, anna, "Shipped", 3)]),
  discussion(3, "others", [comment(1, you, "Has legal answered?", 26)]),
  discussion(4, "you", [comment(1, anna, "FYI @Sam", 50)]),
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

const never = () => new Promise<never>(() => {});

function View(props: {
  discussions: Discussions;
  onReadNow: () => void;
  onSetAside?: (thread: Discussion, aside: boolean) => void;
}) {
  const { discussions, onReadNow, onSetAside = () => {} } = props;
  const [open, setOpen] = useState<readonly OpenItem[]>([]);
  const [at, setAt] = useState(DEVOPS_START);
  const items = {
    known: async () => null,
    read: never,
    start: vi.fn(),
    picture: vi.fn(),
    organizations: vi.fn(),
    comment: vi.fn(),
    check: vi.fn(),
    history: vi.fn(),
  };
  return (
    <DevOpsView
      {...{ discussions, open, at, items, onReadNow, onSetAside }}
      work={none}
      now={NOW}
      onOpen={setOpen}
      onAt={setAt}
      search={{ find: never, more: never }}
      sprint={{
        onTeam: () => () => {},
        read: never,
        known: never,
        teams: never,
        follow: never,
        onLooks: () => () => {},
        look: never,
      }}
      claude={{ sessions: [], onStart: () => {}, onSession: () => {} }}
      onWords={() => {}}
      onStandUp={never}
      builds={[]}
      onFix={() => {}}
      onError={() => {}}
      onSignIn={vi.fn()}
    />
  );
}

/** The view on its Threads tab, stepped to with ⇥. */
function show(discussions: Discussions) {
  const onReadNow = vi.fn();
  render(<View discussions={discussions} onReadNow={onReadNow} />);
  // Past the sprint.
  for (let i = 0; i < 2; i += 1) fireEvent.keyDown(screen.getByRole("region", { name: "DevOps" }), { key: "Tab" });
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
  expect(comments.map((c) => c.textContent)).toEqual([
    "SNYouMon 21Done",
    "Anna L. asks you2h agoIn which language?Not nowX",
  ]);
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

it("opens the folded quiet ones when the picked discussion becomes one", () => {
  const { rerender } = render(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads, 2" }));
  const quietOnes = () => screen.getByRole("button", { name: /quietNobody/ });
  fireEvent.click(quietOnes());
  fireEvent.click(quietOnes());
  row("Item 4").focus();
  const quiet = { ...(ALL[3] as Discussion), waits: "nobody" as const };
  rerender(<View discussions={read([...ALL.slice(0, 3), quiet])} onReadNow={vi.fn()} />);
  expect(screen.getByRole("region", { name: "Item 4" })).toBeTruthy();
  expect(document.activeElement).toBe(row("Item 4"));
  fireEvent.click(quietOnes());
  expect(screen.queryByRole("button", { name: "Item 4" })).toBeNull();
});

it("gives the row its focus back after a click in the discussion, so the list's keys go on", () => {
  show(read(ALL));
  press("n");
  const said = screen.getByRole("list", { name: "Discussion" });
  fireEvent.mouseDown(said);
  said.focus();
  fireEvent.mouseUp(document.body);
  expect(document.activeElement).toBe(row("Item 4"));
});

it("stays at the end of the discussion as a comment arrives, unless you scrolled up", () => {
  const { rerender } = render(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads, 2" }));
  const said = screen.getByRole("list", { name: "Discussion" });
  let tall = 500;
  Object.defineProperty(said, "scrollHeight", { get: () => tall });
  Object.defineProperty(said, "clientHeight", { value: 100 });
  const more = (id: number) => {
    tall += 200;
    const [first, ...rest] = ALL as [Discussion, ...Discussion[]];
    const comments = [...first.comments, comment(id, anna, "One more", 1)];
    rerender(<View discussions={read([{ ...first, comments }, ...rest])} onReadNow={vi.fn()} />);
  };
  more(3);
  expect(said.scrollTop).toBe(600);
  said.scrollTop = 50;
  fireEvent.scroll(said);
  more(4);
  expect(said.scrollTop).toBe(50);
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

/** The view as main keeps it: what is set aside comes back so. */
function Kept() {
  const [all, setAll] = useState(ALL);
  const onSetAside = ({ id }: Discussion, aside: boolean) =>
    setAll((was) => was.map((d) => (d.id === id ? { ...d, mention: aside ? "aside" : "old" } : d)));
  return <View discussions={read(all)} onReadNow={() => {}} onSetAside={onSetAside} />;
}

it("puts a discussion among the quiet ones with X, goes to the next that waits, and takes it back with X", () => {
  render(<Kept />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads, 2" }));
  press("x");
  expect(screen.getByRole("tab", { name: "Threads, 1" })).toBeTruthy();
  expect(document.activeElement).toBe(row("Item 4"));
  // X still held down.
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "x", repeat: true });
  expect(screen.getByRole("tab", { name: "Threads, 1" })).toBeTruthy();
  expect(row("2 quietNobody waits for anybody").getAttribute("aria-expanded")).toBe("false");
  // The last one has no next, so it stays, and says where it went.
  fireEvent.click(screen.getByRole("button", { name: /^Not now/ }));
  expect(screen.getByText("#4, Anna L. mentioned you, set aside")).toBeTruthy();
  expect(document.activeElement).toBe(row("Item 4"));
  press("x");
  expect(screen.getByRole("tab", { name: "Threads, 1" })).toBeTruthy();
  expect(screen.getByText("#4, Anna L. mentioned you")).toBeTruthy();
});

it("has nothing to set aside where nobody waits for you", () => {
  const onSetAside = vi.fn();
  render(<View discussions={read(ALL.slice(1, 3))} onReadNow={vi.fn()} onSetAside={onSetAside} />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads" }));
  press("x");
  expect(onSetAside).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /^Not now/ })).toBeNull();
});

it("says why the mentions are missing over what could be read, and tries again", () => {
  const error = "Azure DevOps didn't say who mentioned you: 503";
  const { onReadNow } = show(read(ALL.slice(1), { failures: [{ organization: "shop", error, partial: true }] }));
  expect(screen.getByRole("status").textContent).toContain(`Some discussions in shop are left out. ${error}`);
  fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  expect(onReadNow).toHaveBeenCalled();
});

it("gives the first row the focus when trying again brings the discussions", () => {
  const failed = { state: "failed", at: new Date(NOW).toISOString(), error: "503", signInRefused: false, next: null };
  const { rerender } = render(<View discussions={failed as Discussions} onReadNow={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads" }));
  screen.getByRole("button", { name: /Try again/ }).focus();
  rerender(<View discussions={{ state: "syncing" }} onReadNow={vi.fn()} />);
  expect(document.activeElement).toBe(document.body);
  rerender(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  expect(document.activeElement).toBe(row("Item 1"));
});

it("takes the focus itself while it has no row, and gives it to the first row that comes", () => {
  const { rerender } = render(<View discussions={{ state: "syncing" }} onReadNow={vi.fn()} />);
  const view = screen.getByRole("region", { name: "DevOps" });
  view.focus();
  press("Tab");
  press("Tab");
  expect(document.activeElement).toBe(view);
  rerender(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  expect(document.activeElement).toBe(row("Item 1"));
});

it("says so when no discussion concerns you, with the way to the sprint", () => {
  show(read([]));
  expect(screen.getByText("No discussion mentions you, and none is on your items.")).toBeTruthy();
  press("Tab");
  press("Tab");
  expect(screen.getByRole("tab", { name: "My work, 0" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.click(screen.getByRole("tab", { name: "Threads" }));
  fireEvent.click(screen.getByRole("button", { name: "See the sprint" }));
  expect(screen.getByRole("tab", { name: "Sprint" }).getAttribute("aria-selected")).toBe("true");
});

it("says in the status bar how many wait for you", () => {
  const status = threadWords;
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
