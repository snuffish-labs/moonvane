import { expect, it } from "vitest";
import { readIssue } from "../../src/issues/issue.js";
import { makeSubIssues, suggestedOf, suggestRequest } from "../../src/issues/sub-issues.js";
import { ISSUE, issueOnGitHub } from "../issue-on-github.js";

const one = (title: string, who: string | null = null) => ({ title, text: `About ${title}`, who });
const make = (hub: ReturnType<typeof issueOnGitHub>, wanted: ReturnType<typeof one>[], children: number[] = []) =>
  makeSubIssues(ISSUE, children, wanted, "made-up", hub.get);

it("makes each under the issue, in order, with its text and who gets it", async () => {
  const hub = issueOnGitHub();
  expect(await make(hub, [one("Take a comma", "sam-l"), one("Take N and S")])).toEqual({
    ...{ state: "sent", made: [188, 189] },
  });
  expect(hub.sent).toEqual([
    {
      ...{ does: "createIssue", repository: "R_1", parent: "I_187" },
      ...{ title: "Take a comma", body: "About Take a comma", who: ["U_1"] },
    },
    {
      ...{ does: "createIssue", repository: "R_1", parent: "I_187" },
      ...{ title: "Take N and S", body: "About Take N and S", who: [] },
    },
  ]);
});

it("stops at the first that GitHub refuses, and says which are there", async () => {
  const hub = issueOnGitHub();
  hub.next.push("goes through", { type: "FORBIDDEN", message: "Sub-issues are off" });
  expect(await make(hub, [one("A"), one("B"), one("C")])).toEqual({
    ...{ state: "refused", error: "Sub-issues are off", mayNot: "item", made: [188] },
  });
  expect(hub.sent).toHaveLength(2);
});

it("looks for one that got no answer, and never makes it twice", async () => {
  const hub = issueOnGitHub();
  hub.next.push("lost, made");
  expect(await make(hub, [one("A")])).toEqual({ state: "sent", made: [188] });
  hub.next.push("lost");
  expect(await make(hub, [one("B")], [188])).toMatchObject({ state: "unsure", made: [] });
  // It arrives late.
  hub.subIssues.push({ number: 189, title: "B", author: { login: "sam-l" } });
  expect(await make(hub, [one("B")], [188])).toEqual({ state: "sent", made: [189] });
  expect(hub.subIssues).toHaveLength(2);
});

it("makes one that a teammate gave the same title", async () => {
  const hub = issueOnGitHub();
  hub.subIssues.push({ number: 188, title: "A", author: { login: "tove" } });
  expect(await make(hub, [one("A")])).toEqual({ state: "sent", made: [189] });
});

it("sends nothing when someone you picked can't get issues there any more", async () => {
  const hub = issueOnGitHub();
  await expect(make(hub, [one("A"), one("B", "tove")])).rejects.toThrow("tove can't be given issues in harbor/web");
  expect(hub.sent).toEqual([]);
});

it("says what was made when the network goes in between", async () => {
  const hub = issueOnGitHub();
  hub.next.push("goes through", "offline");
  expect(await make(hub, [one("A"), one("B")])).toMatchObject({ state: "refused", mayNot: null, made: [188] });
});

it("has Claude go by the issue, and by what was said only where you let it", async () => {
  const issue = await readIssue(ISSUE, "made-up", issueOnGitHub().get);
  const { prompt, noTools } = suggestRequest("/tmp/empty", issue, true);
  expect(prompt).toContain("<description>\nOne.\nTwo.\n</description>");
  expect(prompt).toContain(": First");
  expect(suggestRequest("/tmp/empty", issue, false).prompt).not.toContain("First");
  expect(noTools).toBe(true);
  const [first] = issue.comments;
  if (!first) throw new Error("nothing was said");
  const long = { ...first, text: { ...first.text, text: "x".repeat(21_000) } };
  const newest = { ...first, text: { ...first.text, text: "We drop the N and S part" } };
  const cut = suggestRequest("/tmp/empty", { ...issue, comments: [first, long, newest] }, true).prompt;
  expect(cut).toContain("We drop the N and S part");
  expect(cut).not.toContain(": First");
});

it("takes only what has a title from Claude", () => {
  const issues = [{ title: " Take\na comma ", text: " As in 59,33. " }, { title: "", text: "x" }, { title: "Bare" }, 3];
  expect(suggestedOf({ issues })).toEqual([
    { title: "Take a comma", text: "As in 59,33." },
    { title: "Bare", text: "" },
  ]);
  expect(() => suggestedOf({})).toThrow("without sub-issues");
});
