// @vitest-environment jsdom
import type { Inbox, InboxPull, Work } from "@moonvane/azure-devops/protocol";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useCloses } from "../../../src/renderer/window/closes.js";
import { type To, useRoute } from "../../../src/renderer/window/route.js";

const read: Work = {
  state: "synced",
  at: "",
  items: [],
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
};
const pull = (id: number) => ({ organization: "contoso", repositoryId: "r1", id }) as InboxPull;
const inboxOf = (...pulls: InboxPull[]): Inbox => ({ state: "synced", at: "", pulls, failures: [], error: null });
const item = { organization: "shop", id: 9012, title: "Retry" };

/** The window with an item and a pull request open, in Needs you by now. */
function window(first: { work: Work; inbox: Inbox }) {
  const hook = renderHook(
    ({ work, inbox }) => {
      const { route, go, change } = useRoute();
      useCloses(work, inbox, change, { current: null });
      return { route, go };
    },
    { initialProps: first },
  );
  const open = { key: "contoso/r1/7", asReviewer: true, thread: null };
  const ways: To[] = [{ view: "devops", open: [item] }, { view: "pulls", open }, { view: "needs-you" }];
  for (const to of ways) act(() => hook.result.current.go(to));
  const { route } = hook.result.current;
  expect([route.devops.open, route.pulls.open]).toEqual([[item], open]);
  return { hook, open };
}

describe("what is open closes once it is no longer there", () => {
  it.each([{ state: "signed-out" }, { state: "syncing" }] satisfies Work[])(
    "for good, the open item when the work is $state",
    (gone) => {
      const inbox = inboxOf(pull(7));
      const { hook, open } = window({ work: read, inbox });
      for (const work of [gone, read]) {
        hook.rerender({ work, inbox });
        const { route } = hook.result.current;
        expect([route.view, route.devops.open, route.pulls.open]).toEqual(["needs-you", [], open]);
      }
    },
  );

  it.each([
    ["a sync drops it", inboxOf(pull(8))],
    ["you sign out", { state: "signed-out" }],
  ] satisfies [string, Inbox][])("for good, the open pull request when %s", (_what, gone) => {
    const { hook } = window({ work: read, inbox: inboxOf(pull(7)) });
    for (const inbox of [gone, inboxOf(pull(7))]) {
      hook.rerender({ work: read, inbox });
      const { route } = hook.result.current;
      expect([route.view, route.devops.open, route.pulls.open]).toEqual(["needs-you", [item], null]);
    }
  });

  it("not a pull request the first sync still has to bring", () => {
    const { hook, open } = window({ work: read, inbox: { state: "syncing" } });
    hook.rerender({ work: read, inbox: inboxOf(pull(7)) });
    expect(hook.result.current.route.pulls.open).toEqual(open);
  });
});
