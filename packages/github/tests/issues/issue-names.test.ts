import { expect, it } from "vitest";
import { linkablesFor, peopleOf } from "../../src/issues/issue-names.js";
import { ISSUE } from "../issue-on-github.js";

const repository = { name: "web", owner: { login: "harbor" } };
const answers = (data: unknown, errors?: object[]) => {
  const asked: Record<string, unknown>[] = [];
  const get = (async (_: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)).variables);
    return Response.json({ data, ...(errors && { errors }) });
  }) as unknown as typeof fetch;
  return { asked, get };
};

it("names people by their logins", async () => {
  const { get } = answers({
    viewer: { login: "sam-l" },
    repository: { assignableUsers: { nodes: [{ login: "tove" }, { login: "sam-l" }] } },
  });
  expect(await peopleOf(ISSUE, "made-up", get)).toEqual([
    { id: "tove", name: "tove" },
    { id: "sam-l", name: "sam-l", you: true },
  ]);
  const none = answers({ viewer: { login: "sam-l" }, repository: null }, [{ message: "Not found" }]);
  await expect(peopleOf(ISSUE, "made-up", none.get)).rejects.toThrow("Not found");
});

it("finds an issue or a pull request by its number, and nothing for a number that is none", async () => {
  const pull = { __typename: "PullRequest", number: 214, title: "Paste", repository };
  const { asked, get } = answers({ repository: { found: pull } });
  expect(await linkablesFor(ISSUE, "214", "made-up", get)).toEqual([
    { sign: "#", id: 214, title: "Paste", type: "Pull request", project: "web" },
  ]);
  expect(asked).toEqual([{ owner: "harbor", name: "web", number: 214 }]);
  const none = answers({ repository: { found: null } }, [{ type: "NOT_FOUND", message: "No such number" }]);
  expect(await linkablesFor(ISSUE, "9", "made-up", none.get)).toEqual([]);
});

it("finds them by words in the title, in its own repository only", async () => {
  const issue = { __typename: "Issue", number: 12, title: "Copy a place", issueType: { name: "Bug" }, repository };
  const { asked, get } = answers({ search: { nodes: [issue] } });
  expect(await linkablesFor(ISSUE, 'copy "repo:a/b', "made-up", get)).toMatchObject([{ id: 12, type: "Bug" }]);
  expect(asked[0]?.search).toBe('repo:harbor/web in:title "copy" "repo:a/b"');
});
