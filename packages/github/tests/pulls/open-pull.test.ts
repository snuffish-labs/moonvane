import { expect, it } from "vitest";
import { RateLimited } from "../../src/api/ask.js";
import { NoDrafts, openDraft } from "../../src/pulls/open-pull.js";

const ASK = {
  ...{ organization: "harbor", repository: "web", source: "lanes/4211-date-filter", target: "main" },
  ...{ title: "#4211 Date filter", description: "Include the end date.\n\nKeep the tests green." },
};
const PULLS = "https://api.github.com/repos/harbor/web/pulls";

/** What GitHub has at an address of the repository that isn't its pull requests. */
function otherThan(path: string, branches: string[]): Response | null {
  // GitHub sends whoever asks at its old address on to where it is now.
  if (/^\/repos\/(harbor|old-harbor)\/web$/.test(path))
    return Response.json({ id: 501, name: "web", owner: { login: "harbor" } });
  const [, branch] = path.split("/branches/");
  if (branch === undefined) return null;
  if (branches.includes(decodeURIComponent(branch))) return Response.json({});
  return Response.json({ message: "Branch not found" }, { status: 404 });
}

/** The repository on GitHub, with the two branches. `answers` says how it answers a new pull request; by default it takes it. */
function repository(answers?: (open: () => void) => Response, branches = [ASK.source, "main", "release"]) {
  type Open = { number: number; head: string; base: string };
  const pulls: Open[] = [];
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  const told = ({ number, head, base }: Open) => ({
    number,
    node_id: `P${number}`,
    head: { ref: head },
    base: { ref: base },
  });
  const get = (async (address: string, init?: RequestInit) => {
    if (new Headers(init?.headers).get("Authorization") !== "Bearer good") return new Response("", { status: 401 });
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as Record<string, string>;
      posts.push({ url: address, body });
      const pull = { number: 518 + pulls.length, head: body.head ?? "", base: body.base ?? "" };
      if (answers) return answers(() => pulls.push(pull));
      pulls.push(pull);
      return Response.json(told(pull), { status: 201 });
    }
    const { pathname, searchParams: asked } = new URL(address);
    const other = otherThan(pathname, branches);
    if (other) return other;
    expect(asked.get("state")).toBe("open");
    const isAsked = (p: Open) => `harbor:${p.head}` === asked.get("head") && p.base === asked.get("base");
    return Response.json(pulls.filter(isAsked).map(told));
  }) as typeof fetch;
  return { get, pulls, posts };
}

const no =
  (message: string, errors: object[] = []) =>
  () =>
    Response.json({ message, errors }, { status: 422 });

it("opens a draft from the branch into its target, with the name and the brief", async () => {
  const { get, posts } = repository();
  const pull = { organization: "harbor", repositoryId: "501", id: 518 };
  expect(await openDraft(ASK, "good", get)).toEqual({ pull, node: "P518", already: false });
  const body = { head: ASK.source, base: "main", draft: true, title: ASK.title, body: ASK.description };
  expect(posts).toEqual([{ url: PULLS, body }]);
});

it("opens no second one while one is open from that branch into that target", async () => {
  const { get, posts } = repository();
  const first = await openDraft(ASK, "good", get);
  expect(await openDraft(ASK, "good", get)).toEqual({ ...first, already: true });
  expect(posts).toHaveLength(1);
  expect((await openDraft({ ...ASK, target: "release" }, "good", get)).pull.id).not.toBe(first.pull.id);
});

it("finds it in a repository that moved, where the branch is under the new owner", async () => {
  const { get, posts } = repository();
  const { pull } = await openDraft(ASK, "good", get);
  expect(await openDraft({ ...ASK, organization: "old-harbor" }, "good", get)).toMatchObject({ pull, already: true });
  expect(posts).toHaveLength(1);
});

it("gives the one that someone opened just before it", async () => {
  const { get } = repository((open) => {
    open();
    return no("Validation Failed", [{ message: "A pull request already exists for harbor:lanes/4211-date-filter." }])();
  });
  expect(await openDraft(ASK, "good", get)).toMatchObject({ pull: { id: 518 }, already: true });
});

it("finds the one it opened when the answer was lost, and says when it can't tell", async () => {
  const lost = (open: () => void) => {
    open();
    throw new TypeError("fetch failed");
  };
  const { get, posts } = repository(lost);
  expect(await openDraft(ASK, "good", get)).toMatchObject({ pull: { id: 518 }, already: false });
  expect(posts).toHaveLength(1);
  await expect(openDraft(ASK, "good", repository(() => lost(() => undefined)).get)).rejects.toThrow(
    "GitHub didn't answer, so the pull request may be open. Look in harbor/web first.",
  );
});

it("says that the repository doesn't allow drafts, and opens nothing in its place", async () => {
  const { get, posts } = repository(no("Draft pull requests are not supported in this repository."));
  await expect(openDraft(ASK, "good", get)).rejects.toThrow(
    new NoDrafts("harbor/web doesn't allow draft pull requests, so none was opened."),
  );
  expect(posts).toHaveLength(1);
});

it("opens one ready for review when that was asked for", async () => {
  const { get, posts } = repository();
  await openDraft({ ...ASK, ready: true }, "good", get);
  expect(posts[0]?.body).toMatchObject({ draft: false });
});

it("names the branch GitHub doesn't have, of which GitHub says only that it is invalid", async () => {
  const invalid = no("Validation Failed", [{ resource: "PullRequest", field: "head", code: "invalid" }]);
  await expect(openDraft(ASK, "good", repository(invalid, ["main"]).get)).rejects.toThrow(
    "GitHub has no branch lanes/4211-date-filter in harbor/web",
  );
  await expect(openDraft(ASK, "good", repository(invalid, [ASK.source]).get)).rejects.toThrow("no branch main in");
});

it("says why GitHub refused, that the sign-in ran out, and that it has to wait", async () => {
  const none = "No commits between main and lanes/4211-date-filter";
  await expect(openDraft(ASK, "good", repository(no("Validation Failed", [{ message: none }])).get)).rejects.toThrow(
    `${none}. No pull request was opened in harbor/web.`,
  );
  const mayNot = "Resource not accessible by personal access token";
  const { get } = repository(() => Response.json({ message: mayNot }, { status: 403 }));
  await expect(openDraft(ASK, "good", get)).rejects.toThrow(mayNot);
  await expect(openDraft(ASK, "old", get)).rejects.toThrow("gh auth login");
  const busy = repository(() => Response.json({}, { status: 429, headers: { "retry-after": "60" } }));
  await expect(openDraft(ASK, "good", busy.get)).rejects.toThrow(RateLimited);
});

it("cuts what GitHub would refuse as too long", async () => {
  const { get, posts } = repository();
  await openDraft({ ...ASK, title: "t".repeat(300), description: "d".repeat(70_000) }, "good", get);
  expect(posts[0]?.body).toMatchObject({ title: `${"t".repeat(255)}…`, body: `${"d".repeat(65_535)}…` });
});
