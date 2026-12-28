import { expect, it, vi } from "vitest";
import { bothHosts } from "../../../src/main/pulls/both-hosts.js";

const onDevOps = {
  ...{ organization: "shop", repositoryId: "6ce9-web", id: 7 },
  ...{ title: "Pay", repository: "web", source: "pay" },
};
const onGitHub = { ...onDevOps, organization: "harbor", repositoryId: "501" };

function made() {
  const host = (name: string) => ({
    isTeammates: (cwd: string) => cwd === `/${name}`,
    reviewedIn: (cwd: string) => (cwd === `/${name}` ? { name } : null),
    ...{ mayRead: vi.fn(() => true), reviewContext: vi.fn(() => name), branchOf: vi.fn(() => null) },
    ...{ branchNews: vi.fn(async () => null), review: vi.fn(() => null), endOf: vi.fn(async () => null) },
    ...{ unpushed: vi.fn(async () => null), comments: () => [name] },
  });
  const devOps = { ...host("devops"), state: () => ({ state: "synced", at: "1" }) };
  const gitHub = { ...host("github"), readAt: () => "2" };
  return { devOps, gitHub, both: bothHosts({ devOps, gitHub } as never) };
}

it("asks each pull request's own host, and the other nothing", async () => {
  const { devOps, gitHub, both } = made();
  for (const [pull, own, other] of [
    [onDevOps, devOps, gitHub],
    [onGitHub, gitHub, devOps],
  ] as const) {
    both.mayRead(pull);
    both.reviewContext(pull);
    both.branchOf(pull);
    await both.branchNews(pull, "c1");
    both.review(pull);
    await both.endOf(pull);
    await both.unpushed(pull);
    for (const what of ["mayRead", "reviewContext", "branchOf", "branchNews", "review", "endOf", "unpushed"] as const) {
      expect(own[what]).toHaveBeenCalledOnce();
      expect(other[what]).not.toHaveBeenCalled();
      own[what].mockClear();
    }
  }
  expect(both.comments()).toEqual(["devops", "github"]);
  expect([both.readAt(onDevOps), both.readAt(onGitHub)]).toEqual(["1", "2"]);
});

it("knows a folder with a teammate's branch from either", () => {
  const { both } = made();
  expect(["/devops", "/github", "/mine"].map(both.isTeammates)).toEqual([true, true, false]);
  expect(["/devops", "/github", "/mine"].map(both.reviewedIn)).toEqual([{ name: "devops" }, { name: "github" }, null]);
});
