import type { Unsent, WorkItemKey } from "@moonvane/azure-devops/protocol";
import { expect, it, vi } from "vitest";
import { bothItems, pageOf, withinOf } from "../../../src/main/github/issues.js";

const asked = (host: string) => vi.fn((key: unknown) => Promise.reject(new Error(`${host} ${JSON.stringify(key)}`)));

const waits = (key: string) => ({ key }) as Unsent;

function places() {
  const devOps = {
    ...{ knownItem: vi.fn(() => null), item: asked("azure"), waiting: () => [waits("a")] },
    itemPicture: vi.fn(() => Promise.reject(new Error("azure picture"))),
    ...{ change: asked("azure"), comment: asked("azure"), itemStates: asked("azure"), itemSprints: asked("azure") },
    ...{ people: asked("azure"), linkables: asked("azure"), dropWaiting: asked("azure"), sendHeld: asked("azure") },
    ...{ draftReply: asked("azure"), sumUp: asked("azure") },
    ...{ suggestTasks: asked("azure"), teammates: asked("azure"), createTasks: asked("azure") },
  };
  const gitHub = {
    ...{ knownIssue: vi.fn(() => null), issue: asked("github"), people: asked("github"), linkables: asked("github") },
    ...{ draftReply: asked("github"), sumUp: asked("github") },
    ...{ teammates: asked("github"), milestones: asked("github") },
    suggestSubIssues: vi.fn(async () => [{ title: "Take a comma", text: "As in 59,33." }]),
    createSubIssues: vi.fn(async () => ({ state: "sent" as const, made: [188] })),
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

it("has sub-issues suggested and made on GitHub, and tasks in Azure DevOps", async () => {
  const { gitHub, both } = places();
  const issue: WorkItemKey = { organization: "example-labs/atlas", id: 187 };
  const item: WorkItemKey = { organization: "shop", id: 9012 };
  expect(await both.split(issue, null, true)).toEqual({
    ...{ tasks: [{ title: "Take a comma", text: "As in 59,33.", hours: null }], like: [], discussion: true },
  });
  expect(gitHub.suggestSubIssues).toHaveBeenCalledWith(issue, true);
  await expect(both.split(item, null, true)).rejects.toThrow("azure");
  const tasks = [{ title: "Take a comma", hours: null, who: "tove", text: "As in 59,33." }];
  const asked = { sprint: "atlas", children: [189], tasks };
  expect(await both.createTasks(issue, asked)).toEqual({ state: "sent", made: [188] });
  const [wanted] = [{ title: "Take a comma", text: "As in 59,33.", who: "tove" }];
  expect(gitHub.createSubIssues).toHaveBeenCalledWith(issue, [189], [wanted]);
  await expect(both.createTasks(item, asked)).rejects.toThrow("azure");
  await expect(both.teammates(issue)).rejects.toThrow("github");
  await expect(both.teammates(item)).rejects.toThrow("azure");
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
    await expect(both.draft(key, false)).rejects.toThrow(place);
    await expect(both.sumUp(key, 1)).rejects.toThrow(place);
    await expect(both.linkables(key, { sign: "#", query: "12" })).rejects.toThrow(place);
  }
  expect(both.states(issue)).toEqual([]);
  await expect(both.sprints(issue)).rejects.toThrow("github");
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

it("takes one repository to search, or null for all you track", () => {
  expect(withinOf({ within: null })).toBeNull();
  expect(withinOf({ within: "harbor/web" })).toBe("harbor/web");
  expect(() => withinOf({ within: ["harbor/web"] })).toThrow();
  expect(() => withinOf({})).toThrow();
});

it("takes only a page's start, or null for the first", () => {
  expect(pageOf({ after: null })).toBeNull();
  expect(pageOf({ after: "Y3Vyc29y" })).toBe("Y3Vyc29y");
  expect(() => pageOf({ after: 2 })).toThrow();
  expect(() => pageOf(undefined)).toThrow();
});
