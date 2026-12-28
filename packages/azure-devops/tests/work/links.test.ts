import { expect, it } from "vitest";
import { referencesIn } from "../../src/protocol.js";
import { linkAskOf, linkables } from "../../src/work/links.js";

const WHERE = { organization: "shop", project: "Pay ments" };
const ITEM = {
  id: 9012,
  fields: { "System.TeamProject": "Pay ments", "System.WorkItemType": "Bug", "System.Title": "Retry card payments" },
};
const PULL = {
  pullRequestId: 1493,
  title: "Retry declined cards",
  repository: { id: "r1", project: { name: "Pay ments" } },
};

/** Azure DevOps answering each request by the first part of a url that fits. */
function azure(...answers: [part: string, status: number, body: unknown][]) {
  const asked: { url: string; body: unknown }[] = [];
  const get = (async (url: string, init: RequestInit = {}) => {
    asked.push({
      url: url.replace("https://dev.azure.com", ""),
      body: init.body ? JSON.parse(String(init.body)) : null,
    });
    const [, status, body] = answers.find(([part]) => url.includes(part)) ?? ["", 500, {}];
    return Response.json(body, { status });
  }) as typeof fetch;
  return { get, asked };
}

it("finds numbers that stand as words of their own", () => {
  const text = "See #12, !34. (#5) C#7 page#8 #9a #1.5 wow!6 #0 @Team #3";
  const team = { id: "t", name: "Team #3", at: text.indexOf("@") };
  expect(referencesIn(text, [team]).map((r) => `${r.sign}${r.id}`)).toEqual(["#12", "!34", "#5"]);
  expect(referencesIn("on #12", [])).toEqual([{ sign: "#", id: 12, at: 3 }]);
});

it("finds an item by its number in the whole organization, and nothing where there is none", async () => {
  const { get, asked } = azure(["/workitemsbatch", 200, { value: [ITEM] }]);
  expect(await linkables({ sign: "#", query: "9012" }, WHERE, "Basic x", get)).toEqual([
    { sign: "#", id: 9012, title: "Retry card payments", type: "Bug", project: "Pay ments" },
  ]);
  expect(asked).toMatchObject([{ url: "/shop/_apis/wit/workitemsbatch?api-version=7.1", body: { ids: [9012] } }]);
  const none = azure(["/workitemsbatch", 200, { value: [null] }]);
  expect(await linkables({ sign: "#", query: "9013" }, WHERE, "Basic x", none.get)).toEqual([]);
  // Azure DevOps refuses a larger number than an item can have.
  expect(await linkables({ sign: "#", query: "9999999999" }, WHERE, "Basic x", none.get)).toEqual([]);
  expect(none.asked).toHaveLength(1);
});

it("finds items of the project by the words in their titles, the last changed first", async () => {
  const older = { ...ITEM, id: 9001 };
  const { get, asked } = azure(
    ["/wiql", 200, { workItems: [{ id: 9012 }, { id: 9001 }] }],
    ["/workitemsbatch", 200, { value: [older, ITEM] }],
  );
  const found = await linkables({ sign: "#", query: "card pay" }, WHERE, "Basic x", get);
  expect(found.map((one) => one.id)).toEqual([9012, 9001]);
  expect(asked[0]?.url).toBe("/shop/Pay%20ments/_apis/wit/wiql?$top=20&api-version=7.1");
  expect(JSON.stringify(asked[0]?.body)).toContain(
    "[System.Title] CONTAINS 'card' AND [System.Title] CONTAINS 'pay' ORDER BY [System.ChangedDate] DESC",
  );
});

it("finds a pull request by its number, and gives the project's newest for words", async () => {
  const found = { sign: "!", id: 1493, title: "Retry declined cards", project: "Pay ments", repositoryId: "r1" };
  const one = azure(["/pullrequests/1493", 200, PULL], ["/pullrequests/", 404, {}]);
  expect(await linkables({ sign: "!", query: "1493" }, WHERE, "Basic x", one.get)).toEqual([found]);
  expect(await linkables({ sign: "!", query: "77" }, WHERE, "Basic x", one.get)).toEqual([]);
  const all = azure(["/pullrequests?", 200, { value: [PULL] }]);
  expect(await linkables({ sign: "!", query: "" }, WHERE, "Basic x", all.get)).toEqual([found]);
  expect(all.asked[0]?.url).toContain("/shop/Pay%20ments/_apis/git/pullrequests?searchCriteria.status=all&$top=100");
});

it("says when a pull request couldn't be read, rather than that there is none", async () => {
  const { get } = azure(["/pullrequests/", 403, {}]);
  await expect(linkables({ sign: "!", query: "77" }, WHERE, "Basic x", get)).rejects.toThrow("403");
});

it("takes only # or ! and words from the window", () => {
  expect(linkAskOf({ sign: "!", query: "12", more: 1 })).toEqual({ sign: "!", query: "12" });
  expect(() => linkAskOf({ sign: "@", query: "12" })).toThrow();
  expect(() => linkAskOf({ sign: "#" })).toThrow();
});
