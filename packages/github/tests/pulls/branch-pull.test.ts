import { expect, it } from "vitest";
import { pullFrom } from "../../src/pulls/branch-pull.js";

const BRANCH = { organization: "harbor", repository: "web", source: "fix/rounding" };

/** GitHub with `pulls` from the branch, newest first. */
const having = (pulls: unknown) =>
  (async (address: string) => {
    const { pathname, searchParams: asked } = new URL(address);
    if (pathname === "/repos/harbor/web") return Response.json({ id: 501, name: "web", owner: { login: "Harbor" } });
    expect(pathname).toBe("/repos/Harbor/web/pulls");
    expect([asked.get("state"), asked.get("head")]).toEqual(["all", "Harbor:fix/rounding"]);
    return Response.json(pulls);
  }) as typeof fetch;

const pull = (number: number, state: string, draft = false) => ({
  ...{ number, state, draft, created_at: `2026-12-0${number}T10:00:00Z` },
  head: { ref: BRANCH.source, sha: String(number % 10).repeat(40) },
});

it("gives the branch's open pull request, else the newest that ended, and null when it never had one", async () => {
  const key = (id: number) => ({ organization: "Harbor", repositoryId: "501", id });
  const repository = "Harbor/web";
  expect(await pullFrom(BRANCH, "good", having([]))).toBeNull();
  expect(await pullFrom(BRANCH, "good", having([pull(7, "closed"), pull(5, "closed")]))).toEqual({
    ...{ key: key(7), repository, draft: false, head: "7".repeat(40), ended: true },
  });
  expect(await pullFrom(BRANCH, "good", having([pull(7, "closed"), pull(5, "open", true)]))).toEqual({
    ...{ key: key(5), repository, draft: true, head: "5".repeat(40), ended: false },
  });
});

it("rejects an answer it can't read, rather than say that there is none", async () => {
  await expect(pullFrom(BRANCH, "good", having({}))).rejects.toThrow("GitHub sent no pull requests");
  await expect(pullFrom(BRANCH, "good", having([{ state: "open" }]))).rejects.toThrow("without its number");
});

it("finds the one from your fork in the repository that was forked", async () => {
  const place = (id: number, login: string) => ({ id, name: "web", owner: { login } });
  const get = (async (address: string) => {
    const { pathname, searchParams: asked } = new URL(address);
    if (pathname === "/repos/ada/web") return Response.json({ ...place(77, "ada"), parent: place(501, "harbor") });
    expect(asked.get("head")).toBe("ada:fix/rounding");
    return Response.json(pathname === "/repos/harbor/web/pulls" ? [pull(9, "open")] : [pull(8, "closed")]);
  }) as typeof fetch;
  expect(await pullFrom({ ...BRANCH, organization: "ada" }, "good", get)).toMatchObject({
    ...{ key: { organization: "harbor", repositoryId: "501", id: 9 }, repository: "harbor/web", ended: false },
  });
});
