import { expect, it } from "vitest";
import { askEnd } from "../../src/pulls/ends.js";

const pull = { organization: "harbor", repository: "web", id: 7 };
const ends = (state: unknown) =>
  askEnd(pull, "made-up", (async () =>
    Response.json({ data: { repository: { pullRequest: { state } } } })) as unknown as typeof fetch);

it("says how a pull request that left the list ended, and doesn't guess when GitHub gives no state", async () => {
  expect(await Promise.all(["MERGED", "CLOSED", "OPEN"].map(ends))).toEqual(["completed", "abandoned", "left"]);
  await expect(ends(null)).rejects.toThrow("GitHub gave pull request 7 no state");
});
