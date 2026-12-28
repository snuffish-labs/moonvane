import { expect, it } from "vitest";
import { SignInRefused } from "../../src/api/get.js";
import { openDraft } from "../../src/pulls/open-pull.js";

const ASK = {
  ...{ organization: "shop", project: "shop web", repository: "shop-web" },
  ...{ source: "lanes/4211-date-filter", target: "main" },
  ...{ title: "#4211 Date filter", description: "Include the end date.\n\nKeep the tests green." },
};
const URL_OF_PULLS = "https://dev.azure.com/shop/shop%20web/_apis/git/repositories/shop-web/pullrequests";

/** The repository's pull requests in Azure DevOps. `answers` says how it answers a new one; by default it takes it. */
function repository(answers?: (open: () => void) => Response) {
  type Open = { pullRequestId: number; repository: { id: string }; sourceRefName: string; targetRefName: string };
  const pulls: Open[] = [];
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    if (new Headers(init?.headers).get("Authorization") !== "Basic good") return new Response("", { status: 401 });
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as Record<string, string>;
      posts.push({ url, body });
      const { sourceRefName = "", targetRefName = "" } = body;
      const pull = { pullRequestId: 31 + pulls.length, repository: { id: "r1" }, sourceRefName, targetRefName };
      if (answers) return answers(() => pulls.push(pull));
      pulls.push(pull);
      return Response.json(pull, { status: 201 });
    }
    const asked = new URL(url).searchParams;
    expect(asked.get("searchCriteria.status")).toBe("active");
    const from = (p: Open) =>
      p.sourceRefName === asked.get("searchCriteria.sourceRefName") &&
      p.targetRefName === asked.get("searchCriteria.targetRefName");
    return Response.json({ value: pulls.filter(from) });
  }) as typeof fetch;
  return { get, pulls, posts };
}

it("opens a draft from the branch into its target, with the name and the brief", async () => {
  const { get, posts } = repository();
  expect(await openDraft(ASK, "Basic good", get)).toEqual({
    pull: { organization: "shop", repositoryId: "r1", id: 31 },
    already: false,
  });
  expect(posts).toEqual([
    {
      url: `${URL_OF_PULLS}?api-version=7.1`,
      body: {
        ...{ sourceRefName: "refs/heads/lanes/4211-date-filter", targetRefName: "refs/heads/main", isDraft: true },
        ...{ title: ASK.title, description: ASK.description },
      },
    },
  ]);
});

it("opens no second one while one is open from that branch into that target", async () => {
  const { get, posts } = repository();
  const first = await openDraft(ASK, "Basic good", get);
  expect(await openDraft(ASK, "Basic good", get)).toEqual({ pull: first.pull, already: true });
  expect(posts).toHaveLength(1);
  expect((await openDraft({ ...ASK, target: "release" }, "Basic good", get)).pull.id).not.toBe(first.pull.id);
});

it("finds the one it opened when the answer was lost", async () => {
  const { get, posts } = repository((open) => {
    open();
    throw new TypeError("fetch failed");
  });
  expect(await openDraft(ASK, "Basic good", get)).toMatchObject({ pull: { id: 31 }, already: false });
  expect(posts).toHaveLength(1);
});

it("says why Azure DevOps refused, and that the sign-in ran out", async () => {
  const message = "TF401027: You need the Git 'PullRequestContribute' permission.";
  const { get } = repository(() => Response.json({ message }, { status: 403 }));
  await expect(openDraft(ASK, "Basic good", get)).rejects.toThrow(message);
  await expect(openDraft(ASK, "Basic old", get)).rejects.toThrow(SignInRefused);
});

it("cuts what Azure DevOps would refuse as too long", async () => {
  const { get, posts } = repository();
  await openDraft({ ...ASK, title: "t".repeat(500), description: "d".repeat(5000) }, "Basic good", get);
  expect(posts[0]?.body).toMatchObject({ title: `${"t".repeat(399)}…`, description: `${"d".repeat(3999)}…` });
});
