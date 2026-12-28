// @vitest-environment jsdom
import type { Inbox, InboxPull, PostOutcome } from "@moonvane/azure-devops/protocol";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { keyOf } from "../../../src/renderer/pulls/next.js";
import type { Vote } from "../../../src/renderer/pulls/PostSheet.js";
import { useTogether } from "../../../src/renderer/pulls/together.js";

afterEach(cleanup);

const pull = (id: number) => ({ organization: "contoso", repositoryId: "web", id, group: "waiting" }) as InboxPull;
const POSTED: PostOutcome = { posted: 0, settled: 0, error: null, unsure: false };

/** A run through `updates`, in a window that shows each review as it opens. */
function run(updates = [pull(1), pull(2), pull(3)]) {
  const opened: string[] = [];
  const says = vi.fn();
  const post = vi.fn(async (..._: unknown[]) => POSTED);
  let inbox = { state: "synced", pulls: updates } as unknown as Inbox;
  const props = (showing: InboxPull | null) => ({
    inbox,
    showing: showing && { key: keyOf(showing) },
    post,
    open: (next: InboxPull | null) => opened.push(next ? keyOf(next) : "list"),
    onNotice: says,
  });
  const hook = renderHook((shown: InboxPull | null) => useTogether(props(shown)), {
    initialProps: null as InboxPull | null,
  });
  const show = (id: number | null, repositoryId = "web") =>
    hook.rerender(id === null ? null : { ...pull(id), repositoryId });
  const vote = async (id: number, repositoryId = "web", said: Vote = "approve") => {
    await act(() => hook.result.current.post({ ...pull(id), repositoryId }, [], [], said, {}));
    await act(() => new Promise((done) => setTimeout(done)));
  };
  act(() => hook.result.current.start(updates));
  show(1);
  return {
    opened,
    says,
    post,
    show,
    vote,
    moves: () => hook.result.current.moves(),
    sync: (pulls: InboxPull[]) => {
      inbox = { ...inbox, pulls } as Inbox;
      show(1);
    },
  };
}

it("opens the next one after each vote, and the list after the last", async () => {
  const { opened, says, show, vote } = run();
  expect(says).toHaveBeenLastCalledWith("Dependency updates, 1 of 3");
  await vote(1);
  // The view between two reviews isn't you leaving.
  show(null);
  show(2);
  await vote(2);
  expect(says).toHaveBeenLastCalledWith("Dependency updates, 3 of 3");
  show(3);
  await vote(3);
  expect(opened).toEqual(["contoso/web/1", "contoso/web/2", "contoso/web/3", "list"]);
  expect(says).toHaveBeenLastCalledWith({ news: "All 3 dependency updates have your vote." });
});

it("goes on when a review moves to its session", async () => {
  const { opened, moves, show, vote } = run();
  moves();
  show(null);
  show(1);
  await vote(1);
  expect(opened).toEqual(["contoso/web/1", "contoso/web/2"]);
});

it("stops when you leave, also when you come back and vote", async () => {
  const { opened, says, show, vote } = run();
  show(null);
  // The window no longer says how far you are.
  expect(says).toHaveBeenLastCalledWith({ over: "Dependency updates, 1 of 3" });
  show(1);
  await vote(1);
  expect(opened).toEqual(["contoso/web/1"]);
});

it("stays when the vote didn't go through, or was on another one", async () => {
  const { opened, post, vote } = run();
  await vote(9);
  post.mockResolvedValueOnce({ ...POSTED, error: "Azure DevOps answered 503" });
  await vote(1);
  // Someone pushed, so it waits for you to post again.
  const newer = { head: "b", by: "Anna", commits: [], range: { from: 1, to: 2 }, landings: [] };
  post.mockResolvedValueOnce({ ...POSTED, newer });
  await vote(1);
  // A comment for GitHub had to go in the review's text, so it asks first.
  post.mockResolvedValueOnce({ ...POSTED, aside: { head: "b", quoted: 1 } });
  await vote(1);
  expect(opened).toEqual(["contoso/web/1"]);
});

it("waits for your verdict on GitHub, which a comment isn't", async () => {
  const { opened, vote } = run();
  await vote(1, "web", "comment");
  expect(opened).toEqual(["contoso/web/1"]);
  await vote(1, "web", "approve");
  expect(opened).toEqual(["contoso/web/1", "contoso/web/2"]);
});

it("goes on once the rest of a review went after its verdict", async () => {
  const { opened, post, vote } = run();
  post.mockResolvedValueOnce({ ...POSTED, error: "GitHub answered 502", voted: true });
  await vote(1);
  expect(opened).toEqual(["contoso/web/1"]);
  // The sheet sends what is left without the verdict, which GitHub has.
  await vote(1, "web", "comment");
  expect(opened).toEqual(["contoso/web/1", "contoso/web/2"]);
  // The next one needs a verdict of its own.
  await vote(2, "web", "comment");
  expect(opened).toEqual(["contoso/web/1", "contoso/web/2"]);
});

it("goes on between two repositories whose pull requests have the same number", async () => {
  const { opened, show, vote } = run([pull(1), { ...pull(1), repositoryId: "atlas" }, pull(3)]);
  await vote(1);
  show(1, "atlas");
  await vote(1, "atlas");
  expect(opened).toEqual(["contoso/web/1", "contoso/atlas/1", "contoso/web/3"]);
});

it("passes over one that was merged or voted on meanwhile", async () => {
  const { opened, sync, vote } = run();
  sync([pull(1), { ...pull(2), group: "reviewed" }, pull(3)]);
  await vote(1);
  expect(opened).toEqual(["contoso/web/1", "contoso/web/3"]);
});

it("doesn't say they all have your vote when a sync lost some", async () => {
  const { opened, says, sync, vote } = run();
  sync([]);
  await vote(1);
  expect(opened).toEqual(["contoso/web/1", "list"]);
  expect(says).toHaveBeenLastCalledWith({
    news: expect.stringMatching(/^1 of 3 dependency updates have your vote\. The rest/),
  });
});
