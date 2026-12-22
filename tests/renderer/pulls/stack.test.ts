import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { stacked } from "../../../src/renderer/pulls/stack.js";

const pull = (id: number, source: string, target: string, repositoryId = "web") =>
  ({ organization: "contoso", repositoryId, id, source, target }) as InboxPull;

/** Each as "id", "id on base", and how many build on it. */
const drawn = (...pulls: InboxPull[]) =>
  stacked(pulls.map((pull) => ({ pull }))).map(
    ({ item, on, under }) => `${item.pull.id}${on ? ` on ${on.id}` : ""}${under ? `, ${under} under` : ""}`,
  );

describe("pull requests that build on each other", () => {
  it("puts one under the one it builds on, wherever it stood", () => {
    expect(drawn(pull(2, "csv", "model"), pull(3, "other", "main"), pull(1, "model", "main"))).toEqual([
      "3",
      "1, 1 under",
      "2 on 1",
    ]);
  });

  it("keeps three in the order they build, and counts all that wait for the first", () => {
    expect(drawn(pull(1, "a", "main"), pull(3, "c", "b"), pull(2, "b", "a"), pull(4, "d", "main"))).toEqual([
      "1, 2 under",
      "2 on 1, 1 under",
      "3 on 2",
      "4",
    ]);
  });

  it("takes the same branch name in another repository for another branch", () => {
    expect(drawn(pull(1, "model", "main"), pull(2, "csv", "model", "api"))).toEqual(["1", "2"]);
  });

  it("doesn't take a release for what every other pull request builds on", () => {
    expect(drawn(pull(1, "main", "production"), pull(2, "csv", "main"), pull(3, "fix", "release/7"))).toEqual([
      "1",
      "2",
      "3",
    ]);
  });

  it("lists each once when they go in a loop", () => {
    expect(drawn(pull(1, "a", "b"), pull(2, "b", "a"))).toEqual(["1, 1 under", "2 on 1"]);
    expect(drawn(pull(1, "a", "a"))).toEqual(["1"]);
  });
});
