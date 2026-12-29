// @vitest-environment jsdom
import type {
  Discussions,
  Inbox,
  InboxPull,
  PullThread,
  Unsent,
  Work,
  WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DevOpsView } from "../../src/renderer/devops/DevOpsView.js";
import { myWork } from "../../src/renderer/example/devops-data.js";
import { pullList } from "../../src/renderer/example/pull-list-data.js";
import { ItemLink, Linked, PullLink } from "../../src/renderer/linked.js";
import { narrowTo } from "../../src/renderer/places/narrowed.js";
import { Details } from "../../src/renderer/pulls/About.js";
import { PullsView } from "../../src/renderer/pulls/PullsView.js";
import { PLAIN, writeView } from "../../src/renderer/pulls/view.js";
import { linksOf } from "../../src/renderer/window/came-from.js";
import { useViewFocus } from "../../src/renderer/window/focus.js";
import { type Route, type To, useRoute } from "../../src/renderer/window/route.js";
import { windowAt } from "../helpers/setup-ui-sdk.js";
import { NOTHING_RAN, NOTHING_WAITS } from "./devops/no-outbox.js";
import { details } from "./devops/work-item-details.js";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const never = () => new Promise<never>(() => {});
const pulls = pullList(NOW);
const inbox: Inbox = { state: "synced", at: "2026-12-26T11:59:00Z", pulls, failures: [], error: null };
const organization = "contoso";

const linked = (id: number, title: string, status: string) => ({
  ...{ id, title, status, repositoryId: "r-shop-api", repository: "shop-api", project: "web", head: "c1" },
  ...{ approvals: 0, reviewers: 2, url: `https://dev.azure.com/contoso/web/_git/shop-api/pullrequest/${id}` },
});
const item: WorkItemDetails = details(9012, {
  organization,
  title: "Retry declined card payments",
  pulls: [
    linked(1482, "Checkout: retry failed card payments", "active"),
    linked(1431, "Checkout: retry cards from the page", "abandoned"),
  ],
});
let work = {
  ...{ state: "synced", at: inbox.at, items: [], failures: [], error: null },
  ...{ signInRefused: false, offline: false, next: null },
} as Work;

const threads: PullThread[] = [];
let outbox = NOTHING_WAITS;
const calls = {
  ...{
    onSignIn: () => {},
    onSyncNow: () => {},
    onReviewing: () => {},
    onMergeFailed: () => {},
    startStep: () => {},
    startOwn: () => {},
  },
  ...{
    diff: async () => [],
    iterations: async () => [],
    pushRead: never,
    lines: never,
    threads: async () => threads,
    post: never,
    merge: never,
  },
  ...{ starting: [], onOpen: () => {} },
  yours: {} as ComponentProps<typeof PullsView>["yours"],
};
const onKept: ComponentProps<typeof DevOpsView>["keeping"]["onKept"] = (fn) => {
  fn({});
  return () => {};
};
const devOps = {
  ...{ discussions: { state: "syncing" } as Discussions, onSetAside: () => {}, builds: [] },
  sprint: {
    ...{ onTeam: () => () => {}, onLooks: () => () => {} },
    ...{ read: never, known: never, sizes: never, drop: never, teams: never, follow: never, look: never },
  },
  search: { find: never, issues: async () => null, more: never },
  claude: { sessions: [], onStart: () => {}, onSession: () => {} },
  keeping: { onKept, keep: never },
  ...{
    onWords: () => {},
    onStandUp: never,
    onFix: () => {},
    onError: () => {},
    onReadNow: () => {},
    onSignIn: () => {},
  },
  items: { known: async () => null, read: async () => item, people: async () => [] } as unknown as ComponentProps<
    typeof DevOpsView
  >["items"],
};

let go: (to: To) => void;

/** The window's two views, and a session with a link of its own, on the window's own route. */
function Views() {
  const { route, go: move, change } = useRoute();
  go = move;
  const { view, pulls: at, devops } = route;
  const main = useRef<HTMLElement>(null);
  useViewFocus(main, view);
  return (
    <Linked value={linksOf(route, move, inbox, work, (id) => `Session ${id}`)}>
      <main ref={main} tabIndex={-1}>
        {view === "pulls" && <PullsView {...calls} inbox={inbox} now={NOW} at={at} onAt={change.pulls} />}
        {view === "devops" && (
          <DevOpsView
            {...devOps}
            outbox={outbox}
            pipelines={NOTHING_RAN}
            work={work}
            now={NOW}
            at={devops}
            onAt={change.devops}
          />
        )}
        {view === "session" && (
          <section aria-label={`Session ${route.session.id}, ${route.session.over ?? "chat"}`}>
            <Details pull={pull1482} now={NOW} />
            <ItemLink item={{ organization, id: 9012, title: item.title }} url="https://dev.azure.com/item">
              To the item
            </ItemLink>
          </section>
        )}
      </main>
    </Linked>
  );
}
const pull1482 = pulls.find((p) => p.id === 1482) as InboxPull;

const show = (to: To) => {
  render(<Views />);
  act(() => go(to));
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const esc = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
const onItem = () => screen.findByRole("link", { name: /^!1431/ });
/** The link's own effect moves the focus from the page to it, which React may run a task after it draws the link. */
const focusOnLink = () => waitFor(() => expect(document.activeElement).toBe(button(/^!1482 Checkout/)));
const row = (id: number) => screen.getByRole("complementary", { name: pulls.find((p) => p.id === id)?.title ?? "" });

beforeEach(() => {
  // Room for the panel beside the list.
  vi.stubGlobal("matchMedia", windowAt(2560));
});
afterEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  writeView(PLAIN);
  threads.length = 0;
  outbox = NOTHING_WAITS;
  work = { ...work, items: [] } as Work;
  vi.unstubAllGlobals();
});

describe("a pull request's work item", () => {
  it("opens in Work, and Esc comes back to the pull request it stood on", async () => {
    show({ view: "pulls", row: "contoso/r-shop-api/1482" });
    fireEvent.click(button("#9012 Retry declined card payments"));
    await onItem();
    expect(button("!1482Esc")).toBeTruthy();
    esc();
    expect(row(1482)).toBeTruthy();
    expect(document.activeElement?.closest("li")?.textContent).toContain("!1482");
    // Nothing leads back from here any more, and the item is closed.
    act(() => go({ view: "devops" }));
    expect(screen.queryByRole("region", { name: /#9012$/ })).toBeNull();
  });

  it("comes back to the session it stood in, with its pull request over the chat", async () => {
    show({ view: "session", id: "7", over: "pull" });
    fireEvent.click(button("#9012 Retry declined card payments"));
    await onItem();
    fireEvent.click(button("!1482Esc"));
    expect(screen.getByRole("region", { name: "Session 7, pull" })).toBeTruthy();
    fireEvent.click(button("To the item"));
    await onItem();
    expect(button(/^Session 7/)).toBeTruthy();
  });
});

describe("a link to a pull request", () => {
  type To = Parameters<ReturnType<typeof linksOf>["toPull"]>[0];
  const hub = { ...pull1482, host: "github" as const, repository: "web", repositoryId: "501" };

  it("keeps an owner on GitHub apart from an organization with its name and the same numbers", () => {
    const links = (pull: InboxPull, to: Partial<To> = {}) => {
      const both = { ...inbox, pulls: [pull] } as Inbox;
      const at = { view: "session", session: { id: "7", over: null } } as unknown as Route;
      return linksOf(at, vi.fn(), both, work, () => "").toPull({ organization, id: 1482, ...to });
    };
    expect(links(pull1482)).not.toBeNull();
    expect(links(hub)).toBeNull();
    expect(links(hub, { organization: organization.toUpperCase(), repository: "Web" })).not.toBeNull();
    expect(links(hub, { repository: "api" })).toBeNull();
    expect(links({ ...pull1482, repository: "web" }, { repository: "web" })).toBeNull();
    // An issue's pull request has the repository's id.
    expect(links(hub, { repositoryId: "501" })).not.toBeNull();
    expect(links(hub, { repositoryId: "502" })).toBeNull();
  });
});

describe("a bare number", () => {
  const hub = { ...pull1482, host: "github" as const, organization: "harbor", repository: "web", repositoryId: "501" };
  const { addressOf } = linksOf({} as Route, vi.fn(), { ...inbox, pulls: [pull1482, hub] } as Inbox, work, String);
  const { repositoryId } = pull1482;

  it.each([
    ["#", 7, { organization }, `https://dev.azure.com/${organization}/_workitems/edit/7`],
    ["#", 7, { organization, repositoryId, id: 1 }, `https://dev.azure.com/${organization}/_workitems/edit/7`],
    ["!", 1482, { organization }, pull1482.url],
    // Only a pull request in the inbox says its repository.
    ["!", 7, { organization }, null],
    ["!", 1482, { organization: "fabrikam" }, null],
    ["#", 7, { organization: "harbor/web" }, "https://github.com/harbor/web/issues/7"],
    ["#", 7, { organization: "harbor", repositoryId: "501", id: 1482 }, "https://github.com/harbor/web/issues/7"],
    ["#", 7, { organization: "harbor", repositoryId: "501", id: 9 }, null],
    ["!", 1482, { organization: "harbor/web" }, null],
  ] as const)("%s%i within %j is %j", (sign, id, within, address) =>
    expect(addressOf({ sign, id }, within)).toBe(address),
  );
});

describe("a work item's pull request", () => {
  it("is picked in the list, and Esc comes back to its link, then to the tab", async () => {
    show({ view: "devops", tab: "work", open: [item] });
    await onItem();
    fireEvent.click(button(/^!1482 Checkout/));
    expect(row(1482)).toBeTruthy();
    expect(screen.getByText("back to #9012")).toBeTruthy();
    esc();
    await onItem();
    await focusOnLink();
    esc();
    expect(screen.queryByRole("region", { name: /#9012$/ })).toBeNull();
    expect(screen.getByRole("tab", { name: /^My work/ })).toBeTruthy();
  });

  it("goes to Azure DevOps when it isn't in the inbox, and says so", async () => {
    show({ view: "devops", open: [item] });
    const link = await onItem();
    expect(link.textContent).toBe("!1431 Checkout: retry cards from the page ↗");
    expect(link.getAttribute("href")).toBe("https://dev.azure.com/contoso/web/_git/shop-api/pullrequest/1431");
  });

  it("shows though the view leaves it out", async () => {
    writeView({ ...PLAIN, person: { id: "nobody", name: "Nobody" } });
    show({ view: "devops", open: [item] });
    await onItem();
    fireEvent.click(button(/^!1482 Checkout/));
    expect(row(1482)).toBeTruthy();
  });

  it("names its repository when the list shows only another", async () => {
    narrowTo({ id: "dev.azure.com/contoso/web", name: "web" }, { id: "r-docs", name: "docs" });
    show({ view: "devops", open: [item] });
    await onItem();
    fireEvent.click(button(/^!1482 Checkout/));
    const under = button("Checkout: retry failed card payments").getAttribute("aria-describedby")?.split(" ")[0];
    expect(document.getElementById(under ?? "")?.textContent).toMatch(/^shop-api !1482/);
    // It leaves once you pick another place, also in the title bar.
    act(() => narrowTo({ id: "dev.azure.com/contoso/docs", name: "Docs" }));
    expect(screen.queryByRole("button", { name: "Checkout: retry failed card payments" })).toBeNull();
    expect(screen.getByText("No pull request is open in Docs right now.")).toBeTruthy();
  });

  it("clears what you look for before Esc goes back", async () => {
    show({ view: "devops", open: [item] });
    await onItem();
    fireEvent.click(button(/^!1482 Checkout/));
    const find = screen.getByRole("textbox", { name: "Find a pull request" });
    fireEvent.change(find, { target: { value: "retry" } });
    fireEvent.keyDown(find, { key: "Escape" });
    expect(row(1482)).toBeTruthy();
    esc();
    expect(await onItem()).toBeTruthy();
  });

  it("leaves again once you change what the view leaves out", async () => {
    writeView({ ...PLAIN, person: { id: "nobody", name: "Nobody" } });
    show({ view: "devops", open: [item] });
    await onItem();
    fireEvent.click(button(/^!1482 Checkout/));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "v" });
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Drafts" }));
    expect(screen.queryByRole("complementary", { name: "Checkout: retry failed card payments" })).toBeNull();
  });
});

describe("coming back", () => {
  it("finds the review on its Overview, on the link, with the reply you were writing", async () => {
    threads.push({
      ...{ id: 41, status: "active", path: null, line: null, removed: false, iteration: null },
      comments: [{ id: 1, author: "Anna Lind", text: "Why a new endpoint?", published: inbox.at }],
    });
    show({
      view: "pulls",
      row: "contoso/r-shop-api/1482",
      open: { key: "contoso/r-shop-api/1482", asReviewer: true, thread: null },
    });
    fireEvent.click(await screen.findByRole("tab", { name: /^Files/ }));
    const thread = async () => within(await screen.findByRole("region", { name: "Thread 41" }));
    fireEvent.click((await thread()).getByRole("button", { name: "Reply" }));
    fireEvent.change((await thread()).getByRole("textbox"), { target: { value: "To keep the old one" } });
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    fireEvent.click(button("#9012 Retry declined card payments"));
    await onItem();
    esc();
    expect(screen.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(button("#9012 Retry declined card payments"));
    fireEvent.click(screen.getByRole("tab", { name: /^Files/ }));
    expect((await thread()).getByDisplayValue("To keep the old one")).toBeTruthy();
  });

  it("finds the item that was beside the list, with the focus on the link", async () => {
    const [, second] = myWork(NOW).items;
    work = { ...work, items: myWork(NOW).items } as Work;
    show({ view: "devops" });
    fireEvent.click(await screen.findByRole("button", { name: second?.title ?? "" }));
    await onItem();
    fireEvent.click(button(/^!1482 Checkout/));
    esc();
    await onItem();
    expect(screen.getByRole("region", { name: new RegExp(`#${second?.id}$`) })).toBeTruthy();
    await focusOnLink();
  });

  it("opens the details again where they fold", async () => {
    show({ view: "devops", open: [item] });
    await onItem();
    expect(button("DetailsD").getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button(/^!1482 Checkout/));
    esc();
    await onItem();
    expect(button("DetailsD").getAttribute("aria-expanded")).toBe("true");
  });

  it("goes one step for a key that is held", async () => {
    show({ view: "devops", open: [item] });
    await onItem();
    fireEvent.click(button(/^!1482 Checkout/));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape", repeat: true });
    expect(row(1482)).toBeTruthy();
  });

  it("isn't offered from an item opened out of what waits to be sent", async () => {
    const draft = { comment: { draft: "d1", text: "One", mentions: [] } };
    const waits: Unsent = {
      ...{ key: "a", organization, id: 9050, title: "Show the last try", rev: 1, approved: draft, held: null },
    };
    outbox = { ...NOTHING_WAITS, onChange: (tell) => (tell([waits]), () => {}) };
    show({ view: "pulls", row: "contoso/r-shop-api/1482" });
    fireEvent.click(button("#9012 Retry declined card payments"));
    await onItem();
    fireEvent.keyDown(document.body, { key: "w" });
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Open/ }));
    expect(await screen.findByRole("region", { name: /#9050$/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "!1482Esc" })).toBeNull();
  });
});

it("retraces every link, there and back again", async () => {
  show({ view: "pulls", row: "contoso/r-shop-api/1482" });
  fireEvent.click(button("#9012 Retry declined card payments"));
  await onItem();
  fireEvent.click(button(/^!1482 Checkout/));
  fireEvent.click(button("#9012 Retry declined card payments"));
  await onItem();
  esc();
  expect(screen.getByText("back to #9012")).toBeTruthy();
  esc();
  await onItem();
  expect(button("!1482Esc")).toBeTruthy();
  esc();
  expect(row(1482)).toBeTruthy();
  expect(screen.queryByText(/^back to/)).toBeNull();
});

it("forgets the way back once you go somewhere else", async () => {
  show({ view: "devops", open: [item] });
  await onItem();
  fireEvent.click(button(/^!1482 Checkout/));
  act(() => go({ view: "home" }));
  act(() => go({ view: "pulls" }));
  expect(row(1482)).toBeTruthy();
  expect(screen.queryByText(/^back to/)).toBeNull();
});

it("links to Azure DevOps where no window is around it", () => {
  render(
    <PullLink pull={{ organization, repositoryId: "r-shop-api", id: 1482 }} url="https://dev.azure.com/pull">
      !1482
    </PullLink>,
  );
  expect(within(document.body).getByRole("link", { name: "!1482 ↗" }).getAttribute("href")).toBe(
    "https://dev.azure.com/pull",
  );
});
