import { describe, expect, it } from "vitest";
import { askEnd } from "../../src/pulls/ends.js";

const key = { organization: "shop", repositoryId: "r1", id: 7 };
const answering = (body: unknown) => (async () => Response.json(body)) as unknown as typeof fetch;

describe("how a pull request you reviewed ended", () => {
  it.each([
    ["completed", "completed"],
    ["abandoned", "abandoned"],
    ["active", "left"],
  ])("is asked of Azure DevOps: %s is %s", async (status, end) => {
    expect(await askEnd(key, "Bearer t", answering({ status }))).toEqual({ end, head: null });
  });

  it("keeps the last merge source commit when it is a full SHA, and drops anything else", async () => {
    const sha = "a".repeat(40);
    expect(
      await askEnd(key, "Bearer t", answering({ status: "completed", lastMergeSourceCommit: { commitId: sha } })),
    ).toEqual({ end: "completed", head: sha });
    expect(
      await askEnd(
        key,
        "Bearer t",
        answering({ status: "completed", lastMergeSourceCommit: { commitId: "not-a-sha" } }),
      ),
    ).toEqual({ end: "completed", head: null });
  });

  it("isn't guessed when Azure DevOps gives no status", async () => {
    await expect(askEnd(key, "Bearer t", answering({}))).rejects.toThrow("gave pull request 7 no status");
  });
});
