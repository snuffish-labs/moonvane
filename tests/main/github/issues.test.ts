import type { Unsent, WorkItemKey } from "@moonvane/azure-devops/protocol";
import { expect, it, vi } from "vitest";
import { bothItems, pageOf } from "../../../src/main/github/issues.js";

const asked = (host: string) => vi.fn((key: unknown) => Promise.reject(new Error(`${host} ${JSON.stringify(key)}`)));

const waits = (key: string) => ({ key }) as Unsent;

function places() {
  const devOps = {
    ...{ knownItem: vi.fn(() => null), item: asked("azure"), waiting: () => [waits("a")] },
    itemPicture: vi.fn(() => Promise.reject(new Error("azure picture"))),
    ...{ change: asked("azure"), comment: asked("azure"), itemStates: asked("azure"), itemSprints: asked("azure") },
    ...{ people: asked("azure"), linkables: asked("azure"), dropWaiting: asked("azure"), sendHeld: asked("azure") },
  };
  const gitHub = {
    ...{ knownIssue: vi.fn(() => null), issue: asked("github"), people: asked("github"), linkables: asked("github") },
  };
  const writes = {
    ...{ change: asked("github"), comment: asked("github"), states: () => [], waiting: () => [waits("g")] },
    ...{ drop: asked("github"), sendHeld: asked("github"), has: (key: string) => key === "g" },
  };
  return { devOps, gitHub, both: bothItems(devOps, gitHub, writes) };
}

it("asks GitHub about an issue, and Azure DevOps about any other item", async () => {
  const { devOps, gitHub, both } = places();
  const issue: WorkItemKey = { organization: "example-labs/atlas", id: 187 };
  const item: WorkItemKey = { organization: "shop", id: 9012 };
  await expect(both.read(issue)).rejects.toThrow(/^github .*atlas/);
  await expect(both.read(item)).rejects.toThrow(/^azure .*9012/);
  both.known(issue);
  both.known(item);
  expect(gitHub.knownIssue.mock.calls).toEqual([[issue]]);
  expect(devOps.knownItem.mock.calls).toEqual([[item]]);
  // A picture's address must never carry Azure DevOps' token to GitHub.
  expect(() => both.picture(issue.organization, "https://github.com/a.png")).toThrow("pictures from GitHub");
  expect(devOps.itemPicture).not.toHaveBeenCalled();
});

it("sends each change to the place its item is in, and lists what waits for both", async () => {
  const { both } = places();
  const issue: WorkItemKey = { organization: "example-labs/atlas", id: 187 };
  const item: WorkItemKey = { organization: "shop", id: 9012 };
  const comment = { draft: "d", text: "On it", mentions: [] };
  const move = { what: "state" as const, rev: 1, from: "Todo", to: "Done", comment: null, filled: [] };
  for (const [key, place] of [
    [issue, "github"],
    [item, "azure"],
  ] as const) {
    await expect(both.comment(key, comment)).rejects.toThrow(place);
    await expect(both.change(key, move)).rejects.toThrow(place);
    await expect(both.people(key)).rejects.toThrow(place);
    await expect(both.linkables(key, { sign: "#", query: "12" })).rejects.toThrow(place);
  }
  expect(both.states(issue)).toEqual([]);
  expect(both.sprints(issue)).toEqual([]);
  expect(both.linkables(issue, { sign: "!", query: "12" })).toEqual([]);
  expect(both.waiting().waits.map((w) => w.key)).toEqual(["a", "g"]);
  await expect(both.drop("g")).rejects.toThrow("github");
  await expect(both.sendHeld("a")).rejects.toThrow("azure");
});

it("lists what waits in one place when the other's can't be read", () => {
  const { devOps, both } = places();
  devOps.waiting = () => {
    throw new Error("It is set aside");
  };
  expect(both.waiting()).toMatchObject({ waits: [{ key: "g" }], lost: new Error("It is set aside") });
});

it("takes only a page's start, or null for the first", () => {
  expect(pageOf({ after: null })).toBeNull();
  expect(pageOf({ after: "Y3Vyc29y" })).toBe("Y3Vyc29y");
  expect(() => pageOf({ after: 2 })).toThrow();
  expect(() => pageOf(undefined)).toThrow();
});
