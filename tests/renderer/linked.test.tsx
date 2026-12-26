// @vitest-environment jsdom
import type { Discussions, Inbox, InboxPull, Work, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { type ComponentProps, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DevOpsView } from "../../src/renderer/devops/DevOpsView.js";
import { pullList } from "../../src/renderer/example/pull-list-data.js";
import { ItemLink, Linked, PullLink } from "../../src/renderer/linked.js";
import { Details } from "../../src/renderer/pulls/About.js";
import { PullsView } from "../../src/renderer/pulls/PullsView.js";
import { PLAIN, writeView } from "../../src/renderer/pulls/view.js";
import { linksOf } from "../../src/renderer/window/came-from.js";
import { useViewFocus } from "../../src/renderer/window/focus.js";
import { type To, useRoute } from "../../src/renderer/window/route.js";
import { NOTHING_WAITS } from "./devops/no-outbox.js";
import { details } from "./devops/work-item-details.js";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const never = () => new Promise<never>(() => {});
const pulls = pullList(NOW);
const inbox: Inbox = { state: "synced", at: "2026-12-26T11:59:00Z", pulls, failures: [], error: null };
const organization = "contoso";

const linked = (id: number, title: string, status: string) => ({
  ...{ id, title, status, repositoryId: "r1", repository: "shop-api", project: "web", head: "c1" },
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
const work = {
  ...{ state: "synced", at: inbox.at, items: [], failures: [], error: null },
  ...{ signInRefused: false, offline: false, next: null },
} as Work;

const calls = {
  ...{ onSignIn: () => {}, onSyncNow: () => {}, onReviewing: () => {}, onMergeFailed: () => {}, startStep: () => {} },
  ...{ diff: never, iterations: never, pushRead: never, lines: never, threads: never, post: never, merge: never },
  ...{ starting: [], onOpen: () => {} },
  yours: {} as ComponentProps<typeof PullsView>["yours"],
};
const devOps = {
  ...{ discussions: { state: "syncing" } as Discussions, onSetAside: () => {}, outbox: NOTHING_WAITS, builds: [] },
  sprint: {
    ...{ onTeam: () => () => {}, onLooks: () => () => {} },
    ...{ read: never, known: never, sizes: never, teams: never, follow: never, look: never },
  },
  search: { find: never, more: never },
  claude: { sessions: [], onStart: () => {}, onSession: () => {} },
  keeping: { onKept: () => () => {}, keep: never },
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
    <Linked value={linksOf(route, move, inbox, (id) => `Session ${id}`)}>
      <main ref={main} tabIndex={-1}>
        {view === "pulls" && <PullsView {...calls} inbox={inbox} now={NOW} at={at} onAt={change.pulls} />}
        {view === "devops" && <DevOpsView {...devOps} work={work} now={NOW} at={devops} onAt={change.devops} />}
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
const row = (id: number) => screen.getByRole("complementary", { name: pulls.find((p) => p.id === id)?.title ?? "" });

beforeEach(() => {
  // Room for the panel beside the list.
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  writeView(PLAIN);
  vi.unstubAllGlobals();
});

describe("a pull request's work item", () => {
  it("opens in DevOps, and Esc comes back to the pull request it stood on", async () => {
    show({ view: "pulls", row: "contoso/1482" });
    fireEvent.click(button("#9012 Retry declined card payments"));
    await onItem();
    expect(button("!1482Esc")).toBeTruthy();
    esc();
    expect(row(1482)).toBeTruthy();
    expect(document.activeElement?.closest("li")?.textContent).toContain("!1482");
    // Nothing leads back from here any more, and the item is closed.
    act(() => go({ view: "devops" }));
    expect(screen.queryByRole("region", { name: "#9012" })).toBeNull();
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

describe("a work item's pull request", () => {
  it("is picked in the list, and Esc comes back to its link, then to the tab", async () => {
    show({ view: "devops", tab: "work", open: [item] });
    await onItem();
    fireEvent.click(button(/^!1482 Checkout/));
    expect(row(1482)).toBeTruthy();
    expect(screen.getByText("back to #9012")).toBeTruthy();
    esc();
    await onItem();
    expect(document.activeElement).toBe(button(/^!1482 Checkout/));
    esc();
    expect(screen.queryByRole("region", { name: "#9012" })).toBeNull();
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
});

it("retraces every link, there and back again", async () => {
  show({ view: "pulls", row: "contoso/1482" });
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
    <PullLink pull={{ organization, id: 1482 }} url="https://dev.azure.com/pull">
      !1482
    </PullLink>,
  );
  expect(within(document.body).getByRole("link", { name: "!1482 ↗" }).getAttribute("href")).toBe(
    "https://dev.azure.com/pull",
  );
});
