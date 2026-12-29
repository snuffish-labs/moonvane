// Where a link between a pull request and a work item was followed from (issue 1805), so Esc goes back there.

import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import { TAB_NAMES } from "../devops/place.js";
import type { Links } from "../linked.js";
import { numberOf, onGitHub } from "../pulls/host.js";
import { keyOf } from "../pulls/next.js";
import type { Go, Route, To } from "./route.js";

export type PullKey = Pick<InboxPull, "organization" | "repositoryId" | "id" | "host">;
/** One place in a pull request that a written link is to: a comment thread, or a file by its path. */
export type LinkPlace = { thread: number } | { path: string };
/** `name` is what Esc's button says. */
export type CameFrom = { name: string; to: To };

/**
 * The way back to `at`. `on`: the pull request the link stood on. `to`: the one it goes to. `written`: the address of a
 * link in a text. Each way back holds the one before it, so Esc retraces every link.
 */
function cameFrom(
  at: Route,
  { on, to, written }: { on?: PullKey | undefined; to?: Pick<PullKey, "id">; written?: string | undefined },
  sessionName: (id: string) => string,
): CameFrom {
  const { view, session, pulls, devops } = at;
  if (view === "devops") {
    const { tab, open, from } = devops;
    const item = open.at(-1);
    return {
      name: item ? `#${item.id}` : TAB_NAMES[tab],
      to: { view, tab, open, from, linked: written ?? to?.id ?? null },
    };
  }
  if (view === "needs-you") return { name: "Needs you", to: { view, ...at[view], linked: written ?? null } };
  const returned = on && keyOf(on);
  // The first row counts as picked before any was.
  if (view === "pulls" && on) {
    // What a review was asked to show as it opened isn't asked again.
    const open = pulls.open && { key: pulls.open.key, asReviewer: pulls.open.asReviewer, thread: null };
    return { name: numberOf(on), to: { view, ...pulls, row: keyOf(on), open, returned } };
  }
  if (view !== "session" || session.id === null) throw new Error(`No link to follow stands in ${view}`);
  const { id, over, page, own } = session;
  const name = on ? numberOf(on) : sessionName(id);
  return {
    name,
    to: { view, id, over, page, returned, ...(own && { own: { ...own, thread: null, place: undefined } }) },
  };
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Whether a link to `to` is to this pull request. */
function isTo(p: InboxPull, to: Parameters<Links["toPull"]>[0]): boolean {
  if (p.id !== to.id) return false;
  if (to.repositoryId !== undefined) return p.organization === to.organization && p.repositoryId === to.repositoryId;
  // An owner on GitHub can have an organization's name in Azure DevOps, and the same numbers. GitHub ignores case.
  if (to.repository === undefined) return !onGitHub(p) && p.organization === to.organization;
  return onGitHub(p) && same(p.organization, to.organization) && same(p.repository, to.repository);
}

/** What the links that stand in `at` do. */
export const linksOf = (at: Route, go: Go, inbox: Inbox, sessionName: (id: string) => string): Links => ({
  onItem: (item, on, written) => go({ view: "devops", open: [item], from: cameFrom(at, { on, written }, sessionName) }),
  toPull: (to, on, written) => {
    const pulls = inbox.state === "synced" ? inbox.pulls : [];
    const pull = pulls.find((p) => isTo(p, to));
    if (!pull || (on && keyOf(on) === keyOf(pull))) return null;
    return () =>
      go({
        ...{ view: "pulls", row: keyOf(pull), open: null, place: to.place ?? null },
        from: cameFrom(at, { on, to, written }, sessionName),
      });
  },
  onBack: go,
  returned: at.returned,
});
