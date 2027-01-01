import { expect, it } from "vitest";
import { askEnd } from "../../src/pulls/ends.js";

const pull = { organization: "harbor", repository: "web", id: 7 };
const ends = (state: unknown, headRefOid?: unknown) =>
  askEnd(pull, "made-up", (async () =>
    Response.json({ data: { repository: { pullRequest: { state, headRefOid } } } })) as unknown as typeof fetch);

it("says how a pull request that left the list ended, and doesn't guess when GitHub gives no state", async () => {
  expect(await Promise.all(["MERGED", "CLOSED", "OPEN"].map((s) => ends(s)))).toEqual([
    { end: "completed", head: null },
    { end: "abandoned", head: null },
    { end: "left", head: null },
  ]);
  const sha = "b".repeat(40);
  expect(await ends("MERGED", sha)).toEqual({ end: "completed", head: sha });
  expect(await ends("MERGED", "short")).toEqual({ end: "completed", head: null });
  await expect(ends(null)).rejects.toThrow("GitHub gave pull request 7 no state");
});
