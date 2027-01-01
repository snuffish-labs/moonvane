import { expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { pull } from "../../../src/renderer/example/pull-review-data.js";
import { leftHere } from "../../../src/renderer/pulls/left-here.js";

const yours = pull({ id: 1485, title: "Saved cards", group: "yours", source: "feature/remove-card" });
const key = { organization: yours.organization, repositoryId: yours.repositoryId, id: yours.id };
const own = { ...key, project: "p", repository: "r", title: "t", source: yours.source, target: "main", url: "" };
const session = (id: string, over: Partial<SessionInfo>): SessionInfo => ({
  ...{ id, title: id, cwd: `/work/${id}`, state: "running", startedAt: 0, workLeft: { files: 2, commits: 1 } },
  ...over,
});
const on = { workBranch: yours.source };

it("reads the sessions on its branch, not one on a branch of the same name in another repository", async () => {
  const pullOf = vi.fn(async (id: string) => ({
    // The branch has a second pull request, which is the one main names.
    open: { key: id === "here" ? { ...key, id: 1486 } : { ...key, repositoryId: "other" }, draft: true },
  }));
  const sessions = [
    session("on main", {}),
    session("elsewhere", { ...on, workLeft: { files: 9, commits: 9 } }),
    session("here", on),
  ];
  expect(await leftHere(yours, sessions, pullOf)).toEqual({ files: 2, commits: 1 });
  expect(pullOf.mock.calls).toEqual([["elsewhere"], ["here"]]);
  expect(await leftHere(yours, sessions.slice(0, 2), pullOf)).toBeNull();
});

it("counts each folder once, with the pull request's own, whose branch can have another name", async () => {
  const pullOf = async () => ({ open: { key, draft: true } });
  const sessions = [
    session("pushed", { ...on, workLeft: { files: 0, commits: 0 } }),
    session("fixes", { own, workBranch: `${yours.source}-1485` }),
    session("beside it", { own, cwd: "/work/fixes" }),
  ];
  expect(await leftHere(yours, sessions, pullOf)).toEqual({ files: 2, commits: 1 });
});

it("rejects when a folder on the branch couldn't be read, since it may hold what isn't pushed", async () => {
  await expect(leftHere(yours, [session("own", { own, workLeft: null })], async () => null)).rejects.toThrow(
    "/work/own couldn't be read",
  );
});
