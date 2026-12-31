// @vitest-environment jsdom

import type {
  Discussion,
  Discussions,
  Inbox,
  InboxPull,
  PullThread,
  Work,
  WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DevOpsView } from "../../src/renderer/devops/DevOpsView.js";
import { pullList } from "../../src/renderer/example/pull-list-data.js";
import { Linked, SignedIn } from "../../src/renderer/linked.js";
import { NeedsYou } from "../../src/renderer/needs-you/NeedsYou.js";
import { named } from "../../src/renderer/needs-you/place.js";
import { keyOf } from "../../src/renderer/pulls/next.js";
import { PullsView } from "../../src/renderer/pulls/PullsView.js";
import { ReviewSession } from "../../src/renderer/pulls/ReviewSession.js";
import { PLAIN, writeView } from "../../src/renderer/pulls/view.js";
import { linksOf } from "../../src/renderer/window/came-from.js";
import { useViewFocus } from "../../src/renderer/window/focus.js";
import { type To, useRoute } from "../../src/renderer/window/route.js";
import { targetOf } from "../../src/renderer/written.js";
import { commentEntries, mentionEntry } from "../../src/shared/entries.js";
import { focusedFile } from "../helpers/code-lines.js";
import { windowAt } from "../helpers/setup-ui-sdk.js";
import { heldBy, writeIn } from "../helpers/write-in.js";
import { NOTHING_RAN, NOTHING_WAITS } from "./devops/no-outbox.js";
import { details, html } from "./devops/work-item-details.js";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const never = () => new Promise<never>(() => {});
const organization = "contoso";
const itemUrl = (id: number, org = organization) => `https://dev.azure.com/${org}/web/_workitems/edit/${id}`;
const pullUrl = (id: number, org = organization) => `https://dev.azure.com/${org}/web/_git/shop-api/pullrequest/${id}`;

const others = [
  ["an abandoned pull request", pullUrl(1431)],
  ["an organization you don't sign in to", itemUrl(9013, "fabrikam")],
  ["a pull request in one", pullUrl(1482, "fabrikam")],
  ["one whose name only starts the same", itemUrl(9013, "contoso-eu")],
  ["another site", "https://dev.azure.com.example.test/contoso/web/_workitems/edit/9013"],
  ["another old site", "https://contoso.visualstudio.com.example.test/web/_workitems/edit/9013"],
  ["a page that isn't an item", "https://dev.azure.com/contoso/web/_wiki/wikis/web.wiki/12"],
] as const;
const said = [
  `<p>After <a href="${itemUrl(9013)}">the other item</a>, see <a href="${pullUrl(1482)}">the change</a>.</p>`,
  ...others.map(([name, url]) => `<p><a href="${url}">${name}</a></p>`),
  `<p><a href="${itemUrl(9012)}">this item</a></p>`,
  `<p><a href="https://contoso.visualstudio.com/web/_workitems/edit/9013">the old address</a></p>`,
  `<p><a href="${itemUrl(9013, "Contoso")}">the other case</a></p>`,
  `<p><a href="${pullUrl(1482, "CONTOSO")}">its pull request</a></p>`,
  `<p><a href="${itemUrl(9012, "Contoso")}">this item in capitals</a></p>`,
].join("");
const comment = {
  ...{ id: 1, author: { name: "Anna Lind" }, created: "2026-12-20T09:12:00Z", edited: false },
  text: {
    format: "markdown" as const,
    text: `Blocked by [the old change](${pullUrl(1482)}?_a=files) and [that](${itemUrl(9013)})`,
  },
};
const items: Record<number, WorkItemDetails> = {
  9012: details(9012, { organization, title: "Retry declined cards", description: html(said), comments: [comment] }),
  9020: details(9020, { organization }),
  9013: details(9013, { organization, title: "Tell the customer" }),
  12: details(12, { organization: "harbor/web", title: "Pay twice" }),
};

const all = pullList(NOW);
const described = (pull: InboxPull, description: string): InboxPull => ({
  ...pull,
  about: { workItems: [], titlesError: null, description },
});
const the = (id: number) => all.find((p) => p.id === id) as InboxPull;
const pulls = all.map((p) => {
  if (p.id !== 1482) return p;
  return described(
    p,
    `Does [the item](${itemUrl(9012)}) after [the earlier one](${pullUrl(1471)}). [Mine](${pullUrl(1482)})`,
  );
});
const hub: InboxPull = {
  ...described(the(1482), "After [itself](https://github.com/harbor/web/pull/87#issuecomment-7)."),
  ...{ host: "github", organization: "harbor", repository: "web", repositoryId: "501", id: 87, title: "Pay by card" },
};
const own = pulls.find((p) => p.group === "yours" && p.toWorkThrough) as InboxPull;
const inbox: Inbox = { state: "synced", at: "2026-12-26T11:59:00Z", pulls: [...pulls, hub], failures: [], error: null };
const thread = (id: number, text: string): PullThread => ({
  ...{ id, status: "active", path: null, line: null, removed: false, iteration: null },
  comments: [{ id: 1, author: "Anna Lind", text, published: inbox.at }],
});
const threads = [thread(40, "Why a new endpoint?"), thread(41, `Isn't this [an item](${itemUrl(9012)})?`)];
const discussion: Discussion = {
  ...{ organization, project: "web", id: 9020, type: "Task", title: "Which language?", url: itemUrl(9020) },
  ...{ waits: "others", with: { name: "Anna Lind" }, mention: null, comments: [comment] },
  comment: { id: 1, author: comment.author, text: comment.text.text, created: comment.created },
};

const yours = {
  seen: async () => {},
  read: async () => {},
  suggest: async () => [],
  fixState: async () => null,
  failedBuilds: [],
  ringOf: () => null,
  reply: never,
} as unknown as ComponentProps<typeof PullsView>["yours"];
const calls = {
  ...{
    onSignIn: () => {},
    onSyncNow: () => {},
    onReviewing: () => {},
    onMergeFailed: () => {},
    startStep: () => {},
    startOwn: () => {},
  },
  ...{ diff: async () => [], iterations: async () => [], pushRead: never, lines: never, post: never, merge: never },
  ...{ threads: async () => threads, starting: [], onOpen: () => {}, yours },
};
const work = {
  ...{ state: "synced", at: inbox.at, failures: [], error: null, next: null },
  items: [{ organization: "harbor/web", id: 12, title: "Pay twice", tags: [], changed: inbox.at }],
} as unknown as Work;
const devOps = {
  ...{ onSetAside: () => {}, builds: [], outbox: NOTHING_WAITS, pipelines: NOTHING_RAN },
  discussions: {
    state: "synced",
    at: inbox.at,
    items: [discussion],
    failures: [],
    error: null,
  } as unknown as Discussions,
  work,
  sprint: {
    ...{ onTeam: () => () => {}, onLooks: () => () => {} },
    ...{ read: never, known: never, sizes: never, drop: never, teams: never, follow: never, look: never },
  },
  search: { find: never, issues: async () => null, more: never },
  claude: { sessions: [], onStart: () => {}, onSession: () => {} },
  keeping: { onKept: () => () => {}, keep: never },
  ...{ onWords: () => {}, onStandUp: never, onFix: () => {}, onError: () => {}, onReadNow: () => {} },
  onSignIn: () => {},
  items: {
    known: async () => null,
    read: async ({ id }: { id: number }) => items[id],
    people: async () => [],
  } as unknown as ComponentProps<typeof DevOpsView>["items"],
};

/** A mention, then a comment on a pull request of yours, with a link to that pull request in it. */
const newComment = {
  ...{ organization, repositoryId: the(1482).repositoryId, pull: 1482, title: "Retry", thread: 4, comment: 1 },
  ...{ author: "Anna Lind", path: null, line: null, published: "2026-12-26T11:00:00Z" },
  text: `See [this change](${pullUrl(1482)}) and [the task](${itemUrl(9013)})\n\n<details>\n\n[The log](${itemUrl(9020)})\n</details>`,
};
let queue = [mentionEntry(discussion), ...commentEntries([newComment])];
const nothing = () => {};
const needsYou = {
  ...{ sending: [], said: "", buildsTrouble: null, earlier: [], mac: true, wrap: false, now: NOW },
  ...{ answer: nothing, undo: nothing, onFix: nothing, onOpenCloud: nothing, onNotNow: nothing, onReopen: nothing },
  around: async () => ({ before: [], after: [] }),
  ...{ onOpenComment: nothing, onOpenMentioned: nothing, onHandOff: nothing, onNewSession: nothing },
  ...{ repositoryOf: () => null, about: () => null, sessionName: String, picture: never },
};

let go: (to: To) => void;
const opened = vi.fn();

function Views() {
  const { route, go: move, change } = useRoute();
  go = move;
  const { view, pulls: at, devops } = route;
  const main = useRef<HTMLElement>(null);
  useViewFocus(main, view);
  const inSession = useRef(false);
  inSession.current ||= view === "session";
  return (
    <SignedIn value={[organization]}>
      <Linked
        value={linksOf(
          { ...route, "needs-you": named(queue, route["needs-you"]) },
          move,
          inbox,
          work,
          (id) => `Session ${id}`,
        )}
      >
        <main ref={main} tabIndex={-1}>
          {view === "pulls" && (
            <PullsView
              {...{ ...calls, inbox, now: NOW, at, onAt: change.pulls }}
              onOpen={(pull, how) => {
                opened(pull.id, how);
                move({ view: "pulls", row: keyOf(pull), open: { key: keyOf(pull), ...how } });
              }}
            />
          )}
          {inSession.current && (
            // The window keeps a session behind another view.
            <div hidden={view !== "session"}>
              <ReviewSession
                {...{ ...calls, inbox, now: NOW, id: "7", pull: the1482, shown: true, stopped: null, ended: undefined }}
                {...{ onDiscard: () => {}, onStart: () => {}, onReadNext: () => {}, onBack: () => {} }}
                leftCalls={{ post: never, threads: async () => [], say: () => {} }}
              />
            </div>
          )}
          {view === "needs-you" && (
            <NeedsYou {...{ ...needsYou, queue }} at={route["needs-you"]} onAt={change.needsYou} go={move} />
          )}
          {view === "devops" && <DevOpsView {...devOps} now={NOW} at={devops} onAt={change.devops} />}
        </main>
      </Linked>
    </SignedIn>
  );
}

const show = (to: To) => {
  render(<Views />);
  act(() => go(to));
};
const link = (name: string) => screen.findByRole("link", { name });
/** Clicks a link; whether the app took the click, rather than leave it to the browser. */
const follow = async (name: string, how: object = {}) => !fireEvent.click(await link(name), how);
const esc = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
const page = (id: number) => screen.findByRole("region", { name: new RegExp(`#${id}$`) });
const picked = (id: number) =>
  screen.getByRole("complementary", {
    name: [...pulls, hub].find((p) => p.id === id)?.title ?? "no such pull request",
  });
const review = (pull: InboxPull, asReviewer: boolean): To => {
  const key = keyOf(pull);
  return { view: "pulls", row: key, open: { key, asReviewer, thread: null } };
};
const the1482 = pulls.find((p) => p.id === 1482) as InboxPull;

beforeEach(() => {
  vi.stubGlobal("matchMedia", windowAt(2560));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  writeView(PLAIN);
  vi.unstubAllGlobals();
});

describe("the address of a link", () => {
  const hubTarget = { kind: "pull", organization: "Harbor", repository: "web", id: 87 };
  it.each([
    [itemUrl(9012), { kind: "item", organization, id: 9012 }],
    ["https://dev.azure.com/contoso/_workitems/edit/9012/", { kind: "item", organization, id: 9012 }],
    [`${itemUrl(9012)}?view=x#12`, { kind: "item", organization, id: 9012 }],
    [pullUrl(1482), { kind: "pull", organization, id: 1482 }],
    ["https://dev.azure.com/contoso/_git/web/pullrequest/1482?_a=files", { kind: "pull", organization, id: 1482 }],
    [`${pullUrl(1482)}?discussionId=40`, { kind: "pull", organization, id: 1482, place: { thread: 40 } }],
    [
      `${pullUrl(1482)}?_a=files&path=%2Fsrc%2Fa%20b.ts`,
      { kind: "pull", organization, id: 1482, place: { path: "src/a b.ts" } },
    ],
    [
      `${pullUrl(1482)}?_a=files&path=/src/a.ts&discussionId=40`,
      { kind: "pull", organization, id: 1482, place: { thread: 40 } },
    ],
    [`${itemUrl(9012)}?discussionId=40`, { kind: "item", organization, id: 9012 }],
    ["https://contoso.visualstudio.com/web/_workitems/edit/9012", { kind: "item", organization, id: 9012 }],
    ["https://Contoso.VisualStudio.com/_workitems/edit/9012", { kind: "item", organization, id: 9012 }],
    [
      "https://contoso.visualstudio.com/DefaultCollection/web/_git/shop-api/pullrequest/1482",
      { kind: "pull", organization, id: 1482 },
    ],
    ["https://github.com/Harbor/web/pull/87", { ...hubTarget }],
    ["https://github.com/Harbor/web/pull/87/files?w=1", { ...hubTarget }],
    ["https://github.com/Harbor/web/pull/87#issuecomment-3012345678", { ...hubTarget, place: { thread: 3012345678 } }],
    ["https://github.com/Harbor/web/pull/87#discussion_r2412345678", { ...hubTarget, place: { thread: 2412345678 } }],
    ["https://github.com/Harbor/web/pull/87/changes#r2412345678", { ...hubTarget, place: { thread: 2412345678 } }],
    ["https://github.com/Harbor/web/pull/87#pullrequestreview-12", { ...hubTarget }],
    ["https://github.com/Harbor/web/issues/87", { ...hubTarget, kind: "issue" }],
  ])("%s is one of ours", (url, target) => expect(targetOf(url)).toEqual(target));

  it.each([
    "discussionId=4x",
    "discussionId=0",
    "discussionId=-4",
    "discussionId=99999999999",
    "path=/a.ts",
    "_a=files&path=/",
    "_a=files&path=/src/",
  ])("leaves out what isn't a comment's number or a file's path, as in %s", (rest) =>
    expect(targetOf(`${pullUrl(1482)}?${rest}`)).toEqual({ kind: "pull", organization, id: 1482 }),
  );

  it.each([
    "",
    "/contoso/web/_workitems/edit/9012",
    "http://dev.azure.com/contoso/web/_workitems/edit/9012",
    "https://dev.azure.com:8443/contoso/web/_workitems/edit/9012",
    "https://dev.azure.com@example.test/contoso/web/_workitems/edit/9012",
    "https://example.test/?u=https://dev.azure.com/contoso/web/_workitems/edit/9012",
    `${itemUrl(9012)}/more`,
    itemUrl(0),
    "https://dev.azure.com/contoso/web/_workitems/edit/9012x",
    "https://dev.azure.com/contoso/web/_workitems/edit/99999999999999999999",
    "https://dev.azure.com/contoso/web/_git/shop-api/commit/1482",
    "javascript:alert(1)",
    "http://contoso.visualstudio.com/web/_workitems/edit/9012",
    "https://contoso.visualstudio.com:8443/web/_workitems/edit/9012",
    "https://contoso.visualstudio.com.example.test/web/_workitems/edit/9012",
    "https://contoso.visualstudio.com@example.test/web/_workitems/edit/9012",
    "https://contoso.evilvisualstudio.com/web/_workitems/edit/9012",
    "https://contoso-visualstudio.com/web/_workitems/edit/9012",
    "https://contoso.example.visualstudio.com/web/_workitems/edit/9012",
    "https://visualstudio.com/contoso/web/_workitems/edit/9012",
    "https://contoso.visualstudio.com/more/web/_workitems/edit/9012",
    "http://github.com/harbor/web/pull/87",
    "https://github.com.example.test/harbor/web/pull/87",
    "https://github.com@example.test/harbor/web/pull/87",
    "https://gist.github.com/harbor/web/pull/87",
    "https://github.com/harbor/web/pull/87/commits/abc",
    "https://github.com/harbor/web/pull/87x",
    "https://github.com/harbor/web/issues",
  ])("%j is not", (url) => expect(targetOf(url)).toBeNull());
});

describe("a link in Needs you", () => {
  it("opens the item that a mention names, and Esc comes back to it on the same card", async () => {
    show({ view: "needs-you" });
    expect(await follow("that")).toBe(true);
    await page(9013);
    expect(await screen.findByRole("button", { name: "Needs youEsc" })).toBeTruthy();
    esc();
    const back = await link("that");
    await waitFor(() => expect(document.activeElement).toBe(back));
  });

  it("opens from a comment that isn't the first card, also the pull request it is on, and comes back to that", async () => {
    show({ view: "needs-you" });
    fireEvent.keyDown(window, { key: "j" });
    expect(await follow("this change")).toBe(true);
    expect(picked(1482)).toBeTruthy();
    esc();
    const back = await link("this change");
    await waitFor(() => expect(document.activeElement).toBe(back));
    // Come back to any other way, the card has the focus.
    act(() => go({ view: "devops" }));
    act(() => go({ view: "needs-you" }));
    await waitFor(() => expect(document.activeElement?.className).toBe("kd-needs-open"));
  });

  it("unfolds the part of a comment that the link you come back to stands in", async () => {
    show({ view: "needs-you" });
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.click(await screen.findByText("The log"));
    await page(9020);
    esc();
    const back = await screen.findByText("The log");
    await waitFor(() => expect(document.activeElement).toBe(back));
    expect(back.closest("details")?.open).toBe(true);
  });

  it("comes back to the first card when the one with the link is gone", async () => {
    show({ view: "needs-you" });
    expect(await follow("that")).toBe(true);
    await page(9013);
    const all = queue;
    queue = queue.slice(1);
    esc();
    await waitFor(() => expect(document.activeElement?.className).toBe("kd-needs-open"));
    queue = all;
  });
});

describe("a bare number", () => {
  it("opens the item or the pull request it is of from a comment, and Esc comes back to it", async () => {
    const all = queue;
    queue = commentEntries([
      { ...newComment, text: "As **#9013**, `#9020` and !1471 (C#7, **C**#9012, `C`#9012), not !99" },
    ]);
    show({ view: "needs-you" });
    expect(await follow("#9013")).toBe(true);
    await page(9013);
    esc();
    const back = await link("#9013");
    await waitFor(() => expect(document.activeElement).toBe(back));
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["#9013", "!1471"]);
    expect(await follow("!1471")).toBe(true);
    expect(picked(1471)).toBeTruthy();
    queue = all;
  });

  it("is a link in an item's own text, but not in its code", async () => {
    const { description } = items[9020] as WorkItemDetails;
    items[9020] = {
      ...(items[9020] as WorkItemDetails),
      description: html("<p>After</p><p><b>#9013</b>, see <code>#9012</code> and <b>C</b>#9012</p>"),
    };
    show({ view: "devops", open: [{ organization, id: 9020, title: "Which language?" }] });
    expect(await follow("#9013")).toBe(true);
    await page(9013);
    items[9020] = { ...(items[9020] as WorkItemDetails), description };
    esc();
    await page(9020);
    expect(screen.queryByRole("link", { name: "#9012" })).toBeNull();
  });

  it("on GitHub opens an issue that Work has or a pull request in the inbox, and goes to GitHub for any other", async () => {
    const all = queue;
    queue = commentEntries([
      { ...newComment, organization: "harbor", repositoryId: "501", pull: 87, text: "#12, #87 and #13" },
    ]);
    show({ view: "needs-you" });
    expect(await follow("#13")).toBe(false);
    expect(((await link("#13")) as HTMLAnchorElement).href).toBe("https://github.com/harbor/web/issues/13");
    expect(await follow("#12")).toBe(true);
    await screen.findByRole("region", { name: /#12$/ });
    esc();
    expect(await follow("#87")).toBe(true);
    expect(picked(87)).toBeTruthy();
    queue = all;
  });
});

describe("a link on a work item", () => {
  it.each(["the other item", "the old address", "the other case"])(
    "opens the item of “%s” on top of the open one, and Esc comes back to the link",
    async (name) => {
      show({ view: "devops", open: [{ organization, id: 9012, title: "Retry" }] });
      expect(await follow(name)).toBe(true);
      await page(9013);
      expect(await screen.findByRole("button", { name: "#9012Esc" })).toBeTruthy();
      esc();
      const back = await link(name);
      await waitFor(() => expect(document.activeElement).toBe(back));
      esc();
      await waitFor(() => expect(screen.queryByRole("region", { name: /#9012$/ })).toBeNull());
    },
  );

  it("comes back to each link, one item at a time", async () => {
    const { description } = items[9013] as WorkItemDetails;
    items[9013] = { ...(items[9013] as WorkItemDetails), description: html(`<a href="${itemUrl(9020)}">a third</a>`) };
    show({ view: "devops", open: [{ organization, id: 9012, title: "Retry" }] });
    for (const name of ["the other item", "a third"]) expect(await follow(name)).toBe(true);
    await page(9020);
    for (const name of ["a third", "the other item"]) {
      esc();
      const back = await link(name);
      await waitFor(() => expect(document.activeElement).toBe(back));
    }
    items[9013] = { ...(items[9013] as WorkItemDetails), description };
  });

  it.each(["the change", "the old change", "its pull request"])(
    "picks the pull request of “%s”, and Esc comes back to it",
    async (name) => {
      show({ view: "devops", open: [{ organization, id: 9012, title: "Retry" }] });
      expect(await follow(name)).toBe(true);
      expect(picked(1482)).toBeTruthy();
      expect(screen.getByText("back to #9012")).toBeTruthy();
      esc();
      const back = await link(name);
      await waitFor(() => expect(document.activeElement).toBe(back));
    },
  );

  it("opens outside the app when it leads elsewhere, or to the item itself", async () => {
    show({ view: "devops", open: [{ organization, id: 9012, title: "Retry" }] });
    for (const [name, url] of others) {
      expect(await follow(name)).toBe(false);
      const { href, target, rel } = (await link(name)) as HTMLAnchorElement;
      expect([href, target, rel]).toEqual([url, "_blank", "noreferrer noopener"]);
    }
    expect(await follow("this item")).toBe(false);
    expect(await follow("this item in capitals")).toBe(false);
    expect(await follow("the change", { ctrlKey: true })).toBe(false);
    expect(await page(9012)).toBeTruthy();
  });

  it.each([
    ["a link", `<p><a href="${pullUrl(1482)}?_a=files&amp;path=a.ts">deep down</a></p>`, "deep down"],
    ["a bare number", "<ul><li>#9012</li><li>#9020</li><li>3 more</li></ul>", "#9020"],
  ])("comes back to %s in a part of a long description that was folded", async (_, last, name) => {
    const lines = (n: number) => "<p>One more line.</p>".repeat(n);
    const { description } = items[9013] as WorkItemDetails;
    const long = `<h2>Why</h2>${lines(8)}<h2>How</h2>${lines(8)}${last}`;
    items[9013] = { ...(items[9013] as WorkItemDetails), description: html(long) };
    show({ view: "devops", open: [{ organization, id: 9013, title: "Tell" }] });
    fireEvent.click(await screen.findByRole("button", { name: /^How/ }));
    await follow(name);
    esc();
    const back = await link(name);
    await waitFor(() => expect(document.activeElement).toBe(back));
    items[9013] = { ...(items[9013] as WorkItemDetails), description };
  });

  it.each(["that", "the old change"])("goes from “%s” in Threads, and Esc comes back to it", async (name) => {
    show({ view: "devops", tab: "threads" });
    expect(await follow(name)).toBe(true);
    if (name === "that") await page(9013);
    else expect(picked(1482)).toBeTruthy();
    esc();
    const back = await link(name);
    await waitFor(() => expect(document.activeElement).toBe(back));
  });

  it("comes back to a link in the earlier part of a discussion, which is folded", async () => {
    const { comments } = discussion;
    const more = (id: number) => ({ ...comment, id, text: { format: "markdown" as const, text: `Comment ${id}` } });
    discussion.comments = [comment, ...Array.from({ length: 20 }, (_, i) => more(i + 2))];
    show({ view: "devops", tab: "threads" });
    fireEvent.click(await screen.findByRole("button", { name: /earlier/i }));
    await follow("that");
    await page(9013);
    esc();
    const back = await link("that");
    await waitFor(() => expect(document.activeElement).toBe(back));
    discussion.comments = comments;
  });

  it("gives the row the focus when the link you followed is gone", async () => {
    const { comments } = discussion;
    show({ view: "devops", tab: "threads" });
    await follow("that");
    await page(9013);
    discussion.comments = [{ ...comment, text: { format: "markdown", text: "Never mind" } }];
    esc();
    const row = await screen.findByRole("button", { name: "Which language?" });
    await waitFor(() => expect(document.activeElement).toBe(row));
    discussion.comments = comments;
  });
});

describe("a link on a pull request", () => {
  it("opens the item its description names, and Esc comes back to the link", async () => {
    show(review(the1482, true));
    expect(await follow("the item")).toBe(true);
    await page(9012);
    esc();
    const back = await link("the item");
    await waitFor(() => expect(document.activeElement).toBe(back));
    expect(await follow("Mine")).toBe(false);
  });

  it("picks another pull request, and Esc comes back to the link", async () => {
    show(review(the1482, true));
    expect(await follow("the earlier one")).toBe(true);
    expect(picked(1471)).toBeTruthy();
    expect(screen.getByText("back to !1482")).toBeTruthy();
    act(() => screen.getByRole("region", { name: "Pull requests" }).focus());
    esc();
    const back = await link("the earlier one");
    await waitFor(() => expect(document.activeElement).toBe(back));
  });

  it("comes back to its thread, with the reply you were writing", async () => {
    show(review(the1482, true));
    fireEvent.click(await screen.findByRole("tab", { name: /^Threads/ }));
    const thread = async () => within(await screen.findByRole("region", { name: "Thread 41" }));
    await screen.findByRole("region", { name: "Thread 40" });
    fireEvent.keyDown(screen.getByRole("region", { name: "Threads tab" }), { key: "j" });
    fireEvent.click((await thread()).getByRole("button", { name: /^Reply/ }));
    writeIn((await thread()).getByRole("textbox"), "It is");
    expect(await follow("an item")).toBe(true);
    await page(9012);
    esc();
    expect(heldBy((await thread()).getByRole("textbox"))).toBe("It is");
    expect(screen.getByRole("tab", { name: /^Threads/ }).getAttribute("aria-selected")).toBe("true");
    const back = await link("an item");
    await waitFor(() => expect(document.activeElement).toBe(back));
  });

  it("comes back to your own, with the reply you were writing and the way it goes", async () => {
    show(review(own, false));
    fireEvent.click(await link("an item").then((a) => a.closest("li") as HTMLElement));
    fireEvent.keyDown(screen.getByRole("region", { name: `Your PR !${own.id}` }), { key: "r" });
    writeIn(await screen.findByRole("textbox"), "It is");
    fireEvent.click(screen.getByRole("button", { name: "Ways to reply" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Reply and resolve" }));
    expect(await follow("an item")).toBe(true);
    await page(9012);
    esc();
    expect(heldBy(await screen.findByRole("textbox"))).toBe("It is");
    expect(screen.getByRole("button", { name: /^Reply and resolve/ })).toBeTruthy();
  });

  it("opens your own on the thread asked for, not where a link left it", async () => {
    show(review(own, false));
    const card = async (text: string) => (await screen.findByText(text)).closest("li") as HTMLElement;
    fireEvent.click(await link("an item").then((a) => a.closest("li") as HTMLElement));
    fireEvent.keyDown(screen.getByRole("region", { name: `Your PR !${own.id}` }), { key: "r" });
    writeIn(await screen.findByRole("textbox"), "It is");
    await follow("an item");
    await page(9012);
    const key = keyOf(own);
    act(() => go({ view: "pulls", row: key, open: { key, asReviewer: false, thread: 40 } }));
    expect((await card("Why a new endpoint?")).getAttribute("aria-current")).toBe("true");
    // What you had written isn't lost, nor does it take the focus.
    const field = screen.getByRole("textbox", { name: "Reply in thread 41" });
    expect(heldBy(field)).toBe("It is");
    expect(document.activeElement).not.toBe(field);
  });

  it("isn't followed while your reply is being posted, which would be lost or go out twice", async () => {
    show(review(own, false));
    fireEvent.click(await link("an item").then((a) => a.closest("li") as HTMLElement));
    fireEvent.keyDown(screen.getByRole("region", { name: `Your PR !${own.id}` }), { key: "r" });
    writeIn(await screen.findByRole("textbox"), "It is");
    fireEvent.click(screen.getByRole("button", { name: /^Reply ?(⌘|Ctrl)/ }));
    expect(await follow("an item")).toBe(true);
    expect(screen.queryByRole("region", { name: /#9012$/ })).toBeNull();
    expect(screen.getByDisplayValue("It is")).toBeTruthy();
  });

  it("comes back to its card on your own, whichever thread that was opened on", async () => {
    const key = keyOf(own);
    show({ view: "pulls", row: key, open: { key, asReviewer: false, thread: 40 } });
    await follow("an item");
    await page(9012);
    esc();
    const back = await link("an item");
    await waitFor(() => expect(document.activeElement).toBe(back));
    expect(back.closest("li")?.getAttribute("aria-current")).toBe("true");
  });

  it("comes back to the thread a filter showed, and ↵ on its link follows it", async () => {
    threads.splice(1, 1, { ...(threads[1] as PullThread), status: "fixed", path: "src/a.ts", line: 3 });
    show(review(the1482, true));
    fireEvent.click(await screen.findByRole("tab", { name: /^Threads/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Resolved/ }));
    await follow("an item");
    await page(9012);
    esc();
    const back = await link("an item");
    await waitFor(() => expect(document.activeElement).toBe(back));
    expect(fireEvent.keyDown(back, { key: "Enter" })).toBe(true);
    threads.splice(1, 1, { ...(threads[1] as PullThread), status: "active", path: null, line: null });
  });

  it("comes back to the pushes you were comparing", async () => {
    const push = (id: number) => ({ id, head: `${id}`, author: "Anna Lind", at: inbox.at, commits: [], yours: null });
    const iterations = vi.spyOn(calls, "iterations").mockResolvedValue([push(1), push(2)] as never);
    const diff = vi.spyOn(calls, "diff");
    show(review(the1482, true));
    fireEvent.click(await screen.findByRole("tab", { name: /^Iterations/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Open in Files/ }));
    await waitFor(() => expect(diff.mock.lastCall).toHaveLength(2));
    const compared = diff.mock.lastCall;
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    fireEvent.click(await screen.findByRole("button", { name: /an item/ }));
    await follow("an item");
    await page(9012);
    diff.mockClear();
    esc();
    await link("an item");
    expect(diff.mock.lastCall).toEqual(compared);
    iterations.mockRestore();
    diff.mockRestore();
  });

  it("comes back to the filter and Mine in its Threads tab, until you open the tab again", async () => {
    const [, second] = threads as [PullThread, PullThread];
    const comments = second.comments.map((c) => ({ ...c, authorId: the1482.me }));
    threads.splice(1, 1, { ...second, comments });
    show(review(the1482, true));
    fireEvent.click(await screen.findByRole("tab", { name: /^Threads/ }));
    const pressed = (name: RegExp) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
    fireEvent.click(await screen.findByRole("button", { name: /^Open ·/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Mine/ }));
    await follow("an item");
    await page(9012);
    esc();
    await link("an item");
    expect([pressed(/^Open ·/), pressed(/^Mine/)]).toEqual(["true", "true"]);
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    expect([pressed(/^All/), pressed(/^Mine/)]).toEqual(["true", "false"]);
    threads.splice(1, 1, second);
  });

  it("starts on Overview once the way back is forgotten, with the reply you were writing", async () => {
    show(review(the1482, true));
    fireEvent.click(await screen.findByRole("tab", { name: /^Threads/ }));
    const thread = async () => within(await screen.findByRole("region", { name: "Thread 41" }));
    fireEvent.click(await screen.findByRole("button", { name: /an item/ }));
    fireEvent.click((await thread()).getByRole("button", { name: /^Reply/ }));
    writeIn((await thread()).getByRole("textbox"), "It is");
    await follow("an item");
    await page(9012);
    act(() => go({ view: "home" }));
    act(() => go(review(the1482, true)));
    const overview = await screen.findByRole("tab", { name: "Overview" });
    expect(overview.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector("a[data-view-focus]")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    fireEvent.click(await screen.findByRole("button", { name: /an item/ }));
    expect(heldBy((await thread()).getByRole("textbox"))).toBe("It is");
  });

  it.each(["Overview", "Threads"])("comes back to a link in %s of a review session", async (tab) => {
    show({ view: "session", id: "7" });
    fireEvent.click(await screen.findByRole("tab", { name: new RegExp(`^${tab}`) }));
    if (tab === "Threads") fireEvent.click(await screen.findByRole("button", { name: /an item/ }));
    const followed = await link(tab === "Threads" ? "an item" : "the item");
    followed.focus();
    fireEvent.click(followed);
    await page(9012);
    expect(document.activeElement).not.toBe(followed);
    esc();
    await waitFor(() => expect(document.activeElement).toBe(followed));
    // Gone to in another way, the session has the focus as any has.
    fireEvent.click(followed);
    await page(9012);
    act(() => go({ view: "session", id: "7" }));
    await waitFor(() => expect(document.activeElement?.hasAttribute("data-view-focus")).toBe(true));
    expect(document.activeElement).not.toBe(followed);
  });

  it("picks one that the view leaves out", async () => {
    writeView({ ...PLAIN, person: { id: "nobody", name: "Nobody" } });
    show(review(the1482, true));
    await follow("the earlier one");
    expect(picked(1471)).toBeTruthy();
  });

  it("gives Overview the focus when the link you come back to stands in Threads", async () => {
    show(review(the1482, true));
    fireEvent.click(await screen.findByRole("tab", { name: /^Threads/ }));
    await screen.findByRole("region", { name: "Thread 40" });
    fireEvent.keyDown(screen.getByRole("region", { name: "Threads tab" }), { key: "j" });
    await follow("an item");
    await page(9012);
    esc();
    await link("an item");
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    const overview = screen.getByRole("region", { name: "Overview tab" });
    expect(overview.querySelector(".kd-overview-text")?.hasAttribute("data-view-focus")).toBe(true);
  });

  it.each([
    ["a comment", "<div data-writing><div data-words><textarea>Half a thought</textarea></div></div>"],
    ["a question", '<input class="kd-ask-under-input" value="Half a question">'],
    ["a suggestion", "<div data-suggestion><div data-words><textarea>Half an edit</textarea></div></div>"],
  ])("isn't followed while it would lose %s you are writing, which has the focus again", async (_, html) => {
    show(review(the1482, true));
    await link("the item");
    const writing = document.createRange().createContextualFragment(html);
    const box = writing.querySelector("input, textarea");
    screen.getByRole("region", { name: "Overview tab" }).append(writing);
    await follow("the item");
    expect(document.activeElement).toBe(box);
    expect(screen.queryByRole("region", { name: /#9012$/ })).toBeNull();
  });
});

describe("a link to one place in a pull request", () => {
  const file = (path: string): FileDiff => ({
    ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: path },
    hunks: [
      {
        ...{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, section: "" },
        lines: [{ kind: "add", new: 1, text: `export const at = "${path}";` }],
      },
    ],
  });
  const onLine: PullThread = {
    ...thread(50, "Does this run twice?"),
    ...{ path: "src/payments/PaymentRetryWorker.ts", line: 41 },
    comments: [{ id: 1, author: "Mira Holm", text: "Does this run twice?", published: inbox.at }],
  };
  /** Shows an item whose text links to `query` in a pull request, and follows that. */
  const led = async (query: string, id = 1482) => {
    items[9013] = details(9013, { organization, description: html(`<a href="${pullUrl(id)}?${query}">there</a>`) });
    show({ view: "devops", open: [{ organization, id: 9013, title: "Tell" }] });
    expect(await follow("there")).toBe(true);
    return within(picked(id));
  };
  const enter = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Enter" });
  const toRow = (id: number) => {
    const { title } = pulls.find((p) => p.id === id) as InboxPull;
    act(() =>
      within(screen.getByRole("region", { name: "Pull requests" }))
        .getByRole("button", { name: title })
        .focus(),
    );
  };
  const tab = (name: RegExp) => screen.findByRole("tab", { name }).then((t) => t.getAttribute("aria-selected"));

  beforeEach(() => {
    opened.mockClear();
    vi.spyOn(calls, "threads").mockResolvedValue([...threads, onLine]);
    vi.spyOn(calls, "diff").mockResolvedValue([file("src/a.ts"), file("src/b.ts")] as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it("says whose comment it is and where, and ↵ goes on to it in the review's Threads", async () => {
    let answer: (all: PullThread[]) => void = () => {};
    vi.mocked(calls.threads).mockReturnValueOnce(new Promise((done) => (answer = done)));
    const panel = await led("discussionId=50");
    expect(panel.getByText(/^The link is to/).textContent).toBe("The link is to a comment");
    await act(async () => answer([onLine]));
    await panel.findByText("Mira's comment");
    expect(panel.getByText(/^The link is to/).textContent).toBe(
      "The link is to Mira's comment on PaymentRetryWorker.ts:41",
    );
    const button = (name: RegExp) => panel.getByRole("button", { name });
    expect(button(/^Go on to the comment/).dataset.variant).toBe("primary");
    expect(within(button(/^Go on to the comment/)).getByText("↵")).toBeTruthy();
    expect(button(/^Go on reviewing/).dataset.variant).toBe("secondary");
    expect(within(button(/^Go on reviewing/)).queryByText("↵")).toBeNull();
    // Following it opened nothing by itself.
    expect(opened).not.toHaveBeenCalled();
    toRow(1482);
    enter();
    expect(await screen.findByRole("region", { name: "Thread 50" })).toBeTruthy();
    expect(await tab(/^Threads/)).toBe("true");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("goes on to the thread of a reply on GitHub, whose number is its own", async () => {
    const reply = { id: 2412345699, author: "Sara Kay", text: "It does.", published: inbox.at };
    const onHub = { ...onLine, id: 2412345678, comments: [{ ...onLine.comments[0], id: 2412345678 }, reply] };
    vi.mocked(calls.threads).mockResolvedValue([...threads, onHub as PullThread]);
    const url = "https://github.com/Harbor/Web/pull/87#discussion_r2412345699";
    items[9013] = details(9013, { organization, description: html(`<a href="${url}">there</a>`) });
    show({ view: "devops", open: [{ organization, id: 9013, title: "Tell" }] });
    expect(await follow("there")).toBe(true);
    const panel = within(picked(87));
    await panel.findByText("Sara's comment");
    fireEvent.click(panel.getByRole("button", { name: /^Go on to the comment/ }));
    expect(await screen.findByRole("region", { name: "Thread 2412345678" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    // A link to the page it stands on is the browser's.
    fireEvent.click(await screen.findByRole("tab", { name: /^Overview/ }));
    expect(await follow("itself")).toBe(false);
  });

  it("says no more than that it is a comment when the comments can't be read", async () => {
    vi.mocked(calls.threads).mockRejectedValue(new Error("HTTP 500"));
    const panel = await led("discussionId=50");
    await act(async () => {});
    expect(panel.getByText(/^The link is to/).textContent).toBe("The link is to a comment");
  });

  it("names a comment on the whole pull request, and one of yours", async () => {
    vi.mocked(calls.threads).mockResolvedValue([
      { ...onLine, path: null, line: null, comments: onLine.comments.map((c) => ({ ...c, authorId: the1482.me })) },
    ]);
    const panel = await led("discussionId=50");
    await panel.findByText("your comment");
    expect(panel.getByText(/^The link is to/).textContent).toBe("The link is to your comment on the pull request");
  });

  it("opens the review and says so when the comment isn't there", async () => {
    const panel = await led("discussionId=77");
    fireEvent.click(await panel.findByRole("button", { name: /^Go on to the comment/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Couldn't find the comment the link is to/);
    expect(await tab(/^Threads/)).toBe("true");
  });

  it("goes on to a file in the review's Files", async () => {
    const panel = await led("_a=files&path=/src/b.ts");
    expect((await panel.findByText(/^The link is to/)).textContent).toBe("The link is to b.ts");
    toRow(1482);
    enter();
    expect(await tab(/^Files/)).toBe("true");
    await waitFor(() => expect(focusedFile()).toBe("src/b.ts"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens the review and says so when the pull request doesn't change the file", async () => {
    const panel = await led("_a=files&path=/src/gone.ts");
    fireEvent.click(await panel.findByRole("button", { name: /^Go on to the file/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't open src/gone.ts in Files: this pull request doesn't change it.",
    );
    expect(await tab(/^Files/)).toBe("true");
  });

  it("still goes back to the link on Esc, and forgets the place once you pick another row", async () => {
    await led("discussionId=50");
    esc();
    const back = await link("there");
    await waitFor(() => expect(document.activeElement).toBe(back));
    fireEvent.click(back);
    expect(within(picked(1482)).getByText(/^The link is to/)).toBeTruthy();
    toRow(1482);
    expect(within(picked(1482)).getByText(/^The link is to/)).toBeTruthy();
    toRow(1471);
    expect(screen.queryByText(/^The link is to/)).toBeNull();
    toRow(1482);
    expect(within(picked(1482)).getByRole("button", { name: /^(Start|Go on review)/ }).dataset.variant).toBe("primary");
    expect(screen.queryByText(/^The link is to/)).toBeNull();
  });

  it("forgets the place when you go to Pull requests another way", async () => {
    await led("discussionId=50");
    act(() => go({ view: "home" }));
    act(() => go({ view: "pulls" }));
    expect(picked(1482)).toBeTruthy();
    expect(screen.queryByText(/^The link is to/)).toBeNull();
  });

  it("goes on to the card of a comment on your own", async () => {
    const panel = await led("discussionId=41", own.id);
    fireEvent.click(await panel.findByRole("button", { name: /^Go on to the comment/ }));
    await screen.findByRole("region", { name: `Your PR !${own.id}` });
    const card = (await link("an item")).closest("li");
    expect(card?.getAttribute("aria-current")).toBe("true");
  });

  it("goes on to the card of a comment on your own that nobody can resolve", async () => {
    const said = { ...onLine, status: "comment" as const, path: null, line: null };
    vi.mocked(calls.threads).mockResolvedValue([...threads, said]);
    const panel = await led("discussionId=50", own.id);
    await panel.findByText("Mira's comment");
    fireEvent.click(panel.getByRole("button", { name: /^Go on to the comment/ }));
    const view = await screen.findByRole("region", { name: `Your PR !${own.id}` });
    const card = (await within(view).findByText("Does this run twice?")).closest("li");
    expect(card?.getAttribute("aria-current")).toBe("true");
  });

  it("goes on to the card of an open comment you wrote on your own", async () => {
    const mine = { ...onLine, comments: onLine.comments.map((c) => ({ ...c, authorId: own.author.id })) };
    vi.mocked(calls.threads).mockResolvedValue([...threads, mine]);
    const panel = await led("discussionId=50", own.id);
    await panel.findByText("your comment");
    fireEvent.click(panel.getByRole("button", { name: /^Go on to the comment/ }));
    const view = await screen.findByRole("region", { name: `Your PR !${own.id}` });
    const card = (await within(view).findByText("Does this run twice?")).closest("li");
    expect(card?.getAttribute("aria-current")).toBe("true");
  });

  it("goes on to a resolved comment on your own in its review, as the cards leave it out", async () => {
    vi.mocked(calls.threads).mockResolvedValue([...threads, { ...onLine, status: "fixed" }]);
    const panel = await led("discussionId=50", own.id);
    await panel.findByText("Mira's comment");
    fireEvent.click(panel.getByRole("button", { name: /^Go on to the comment/ }));
    expect(await screen.findByRole("region", { name: "Thread 50" })).toBeTruthy();
  });

  it("says why a settled comment on your own has no card, when you go on before it was read", async () => {
    vi.mocked(calls.threads)
      .mockReturnValueOnce(never())
      .mockResolvedValue([...threads, { ...onLine, status: "fixed" }]);
    const panel = await led("discussionId=50", own.id);
    fireEvent.click(panel.getByRole("button", { name: /^Go on to the comment/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("isn't here: it is settled");
  });

  it("says so when a comment on your own isn't there", async () => {
    const panel = await led("discussionId=77", own.id);
    fireEvent.click(await panel.findByRole("button", { name: /^Go on to the comment/ }));
    await screen.findByRole("region", { name: `Your PR !${own.id}` });
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Couldn't find the comment the link is to/);
  });

  it.each([
    ["src/b.ts", null],
    ["src/gone.ts", "Couldn't open src/gone.ts in Files: this pull request doesn't change it."],
  ])("goes on to %s of your own in its Files", async (path, says) => {
    const panel = await led(`_a=files&path=/${path}`, own.id);
    fireEvent.click(await panel.findByRole("button", { name: /^Go on to the file/ }));
    await screen.findByRole("region", { name: `Your PR !${own.id}` });
    expect(await tab(/^Files/)).toBe("true");
    if (says) expect((await screen.findByRole("alert")).textContent).toBe(says);
    else await waitFor(() => expect(focusedFile()).toBe(path));
  });
});
