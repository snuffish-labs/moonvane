import { expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { pull } from "../../../src/renderer/example/pull-review-data.js";
import { leftHere } from "../../../src/renderer/pulls/left-here.js";

const yours = pull({ id: 1485, title: "Saved cards", group: "yours", source: "feature/remove-card" });
const key = { organization: yours.organization, repositoryId: yours.repositoryId, id: yours.id };
const left = { files: 2, commits: 1 };
const session = (id: string, over: Partial<SessionInfo>): SessionInfo => ({
  ...{ id, title: id, cwd: `/work/${id}`, state: "running", startedAt: 0, workLeft: left },
  ...over,
});

it("reads the session whose branch has the pull request open, not one of the same name in another repository", async () => {
  const pullOf = vi.fn(async (id: string) => ({
    open: { key: id === "here" ? key : { ...key, repositoryId: "other" }, draft: true },
  }));
  const sessions = [
    session("on main", {}),
    session("elsewhere", { workBranch: yours.source, workLeft: { files: 0, commits: 0 } }),
    session("here", { workBranch: yours.source }),
  ];
  expect(await leftHere(yours, sessions, pullOf)).toEqual(left);
  expect(pullOf.mock.calls).toEqual([["elsewhere"], ["here"]]);
  expect(await leftHere(yours, sessions.slice(0, 2), pullOf)).toBeNull();
});

it("knows the pull request's own session without asking, and says nothing for a folder that couldn't be read", async () => {
  const pullOf = vi.fn(async () => null);
  const own = { ...key, project: "p", repository: "r", title: "t", source: yours.source, target: "main", url: "" };
  const on = { own, branch: { name: yours.source, pushed: true } } as Partial<SessionInfo>;
  expect(await leftHere(yours, [session("own", on)], pullOf)).toEqual(left);
  expect(await leftHere(yours, [session("own", { ...on, workLeft: null })], pullOf)).toBeNull();
  expect(pullOf).not.toHaveBeenCalled();
});
