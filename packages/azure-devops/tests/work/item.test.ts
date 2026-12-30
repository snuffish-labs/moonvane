import { describe, expect, it } from "vitest";
import { itemPicture, pictureOf, readItem, setAsideOf, workItemKeyOf } from "../../src/work/item.js";

const G = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const KEY = { organization: "shop", id: 9012 };
const BASE = "https://dev.azure.com/shop";
const LINK = "System.LinkTypes.Hierarchy";
const ana = {
  id: G(8),
  displayName: "Anna L.",
  _links: { avatar: { href: `${BASE}/_apis/GraphProfile/MemberAvatars/aad.QW5h` } },
};
const sam = { id: G(9), displayName: "Sam" };
const ANA = { name: "Anna L.", id: G(8), avatar: "shop/aad.QW5h" };

const TYPES = [
  {
    name: "Story",
    states: [
      { name: "New", category: "Proposed" },
      { name: "Active", category: "InProgress" },
    ],
  },
  {
    name: "Task",
    states: [
      { name: "Doing", category: "InProgress" },
      { name: "Shipped", category: "Completed" },
    ],
  },
];

const fields = (type: string, title: string, state: string, more: object = {}) => ({
  "System.TeamProject": "Payments",
  "System.WorkItemType": type,
  "System.Title": title,
  "System.State": state,
  "System.IterationPath": "Payments\\Sprint 51",
  "System.CreatedBy": ana,
  "System.CreatedDate": "2026-12-01T09:00:00Z",
  ...more,
});
const link = (rel: string, id: number) => ({ rel: `${LINK}-${rel}`, url: `${BASE}/_apis/wit/workItems/${id}` });
const artifact = (name: string, path: string) => ({
  rel: "ArtifactLink",
  url: `vstfs:///Git/${path}`,
  attributes: { name },
});

type Item = { fields: object; relations?: object[]; multilineFieldsFormat?: object };
type Answers = { items: Record<number, Item>; comments?: object[][]; pulls?: Record<number, object>; down?: RegExp };

function commentsPage(pages: object[][], url: string) {
  const page = Number(/continuationToken=(\d+)/.exec(url)?.[1] ?? 0);
  return { comments: pages[page], ...(page + 1 < pages.length && { continuationToken: String(page + 1) }) };
}

function batch(items: Record<number, Item>, body: string) {
  const { ids, errorPolicy } = JSON.parse(body) as { ids: number[]; errorPolicy?: string };
  // Without this, one item you may not see refuses them all.
  if (errorPolicy !== "omit" && ids.some((id) => !items[id])) return new Response("", { status: 404 });
  return Response.json({ value: ids.map((id) => (items[id] ? { id, rev: 1, ...items[id] } : null)) });
}

/** Azure DevOps holding these items; what `down` matches answers 503. */
function azure({ items, comments = [[]], pulls = {}, down }: Answers) {
  const asked: string[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    asked.push(url);
    if (down?.test(url)) return new Response("", { status: 503, statusText: "Down" });
    if (url.endsWith("/connectionData")) return Response.json({ authenticatedUser: { id: G(9) } });
    if (url.includes("/workitemtypes?")) return Response.json({ value: TYPES });
    if (url.includes("/comments?")) return Response.json(commentsPage(comments, url));
    if (url.includes("/workitemsbatch?")) return batch(items, String(init?.body));
    const pull = /pullRequests\/(\d+)\?/.exec(url);
    if (pull) return Response.json(pulls[Number(pull[1])]);
    const item = items[Number(/workitems\/(\d+)\?/.exec(url)?.[1])];
    return item ? Response.json({ rev: 23, ...item }) : new Response("", { status: 404 });
  }) as typeof fetch;
  return { get, asked };
}

const read = (answers: Answers) => readItem(KEY, "Basic x", azure(answers).get, { states: new Map(), you: new Map() });

describe("one work item", () => {
  it("comes with its text, people, tasks and what it is part of", async () => {
    const item = await read({
      items: {
        9012: {
          fields: fields("Story", "Retry declined cards", "Active", {
            "System.AssignedTo": sam,
            "System.Description": "<div>Try again</div>",
            "Microsoft.VSTS.Common.AcceptanceCriteria": "- Never twice",
            "Microsoft.VSTS.Scheduling.RemainingWork": 8,
          }),
          multilineFieldsFormat: { "Microsoft.VSTS.Common.AcceptanceCriteria": "markdown" },
          relations: [link("Reverse", 8801), link("Forward", 9106), link("Forward", 9107), link("Forward", 9999)],
        },
        8801: { fields: fields("Story", "Fewer lost orders", "New") },
        9106: { fields: fields("Task", "Stop on cancel", "Doing", { "System.AssignedTo": ana }) },
        9107: { fields: fields("Task", "Add the queue", "Shipped") },
      },
    });
    expect(item).toMatchObject({
      project: "Payments",
      id: 9012,
      rev: 23,
      type: "Story",
      title: "Retry declined cards",
      state: "Active",
      category: "inProgress",
      sprint: "Payments\\Sprint 51",
      createdBy: ANA,
      assigned: { name: "Sam", id: G(9), you: true },
      description: { format: "html", text: "<div>Try again</div>" },
      criteria: { format: "markdown", text: "- Never twice" },
      steps: null,
      severity: null,
      foundIn: null,
      remaining: 8,
      url: `${BASE}/Payments/_workitems/edit/9012`,
      related: { parent: { id: 8801, title: "Fewer lost orders", criteria: null } },
    });
    // The one you may not see is left out.
    expect("error" in item.related ? [] : item.related.children).toEqual([
      expect.objectContaining({ id: 9106, state: "Doing", category: "inProgress", assigned: ANA }),
      expect.objectContaining({ id: 9107, state: "Shipped", category: "finished", assigned: null }),
    ]);
  });

  it("with nothing under it comes with its parent's criteria, and reads none of its parent's other tasks", async () => {
    const criteria = "<ul><li>One email</li></ul>";
    const devops = azure({
      items: {
        9012: { fields: fields("Task", "Send the email", "Doing"), relations: [link("Reverse", 9000)] },
        9000: {
          fields: fields("Story", "Tell the customer", "Active", {
            "Microsoft.VSTS.Common.AcceptanceCriteria": criteria,
          }),
          relations: [link("Forward", 9012), link("Forward", 9013)],
        },
        9013: { fields: fields("Task", "Translate it", "Doing") },
      },
    });
    const { related } = await readItem(KEY, "Basic x", devops.get, { states: new Map(), you: new Map() });
    expect(related).toEqual({
      parent: expect.objectContaining({ id: 9000, criteria: { format: "html", text: criteria } }),
      children: [],
    });
    expect(devops.asked.filter((url) => url.includes("/workitemsbatch?"))).toEqual([]);
  });

  it("with only a title has nothing else", async () => {
    const item = await read({
      items: { 9012: { fields: fields("Story", "Slow search", "New", { "System.Description": "  " }) } },
    });
    expect(item).toMatchObject({
      assigned: null,
      description: null,
      criteria: null,
      steps: null,
      remaining: null,
      related: { parent: null, children: [] },
      comments: [],
      attachments: [],
      branches: [],
      pulls: [],
    });
  });

  it("has every page of its discussion, without deleted comments and with names for Markdown mentions", async () => {
    const comment = (id: number, text: string, more: object = {}) => ({
      id,
      text,
      format: "html",
      createdBy: ana,
      createdDate: "2026-12-02T09:00:00Z",
      modifiedDate: "2026-12-02T09:00:00Z",
      ...more,
    });
    const { comments } = await read({
      items: { 9012: { fields: fields("Story", "Retry", "Active") } },
      comments: [
        [comment(1, "<b>Hi</b>"), comment(2, "gone", { isDeleted: true })],
        [
          comment(3, `@<${G(1).toUpperCase()}> which language?`, {
            format: "markdown",
            renderedText: `<p><a href="" data-vss-mention="version:2.0,${G(1)}" class="mention-link ">@Snuffish &amp; Co</a> which language?</p>`,
            modifiedDate: "2026-12-02T10:00:00Z",
          }),
        ],
      ],
    });
    expect(comments).toEqual([
      {
        id: 1,
        author: ANA,
        text: { format: "html", text: "<b>Hi</b>" },
        created: "2026-12-02T09:00:00Z",
        edited: false,
      },
      {
        id: 3,
        author: ANA,
        text: { format: "markdown", text: "@Snuffish & Co which language?" },
        created: "2026-12-02T09:00:00Z",
        edited: true,
        mentions: true,
      },
    ]);
  });

  it("lists its attachments, branches and pull requests, each pull request with its approvals", async () => {
    const at = `${G(1)}%2F${G(2)}%2F`;
    const item = await read({
      items: {
        9012: {
          fields: fields("Story", "Retry", "Active"),
          relations: [
            {
              rel: "AttachedFile",
              url: `${BASE}/${G(1)}/_apis/wit/attachments/${G(3)}`,
              attributes: { name: "codes.xlsx", resourceSize: 48_000 },
            },
            artifact("Branch", `Ref/${at}GBfeature%2F9012-retry`),
            artifact("Pull Request", `PullRequestId/${at}1493`),
            artifact("Pull Request", `PullRequestId/${at}1500`),
            artifact("Fixed in Commit", `Commit/${at}abc`),
          ],
        },
      },
      pulls: {
        1493: {
          title: "Retry cards",
          status: "active",
          repository: { id: "r1", name: "shop-api", project: { name: "Payments" } },
          lastMergeSourceCommit: { commitId: "c1".repeat(20) },
          reviewers: [{ vote: 10 }, { vote: 0 }, { vote: 10, isContainer: true }],
        },
      },
    });
    expect(item.attachments).toEqual([
      {
        name: "codes.xlsx",
        size: 48_000,
        url: `${BASE}/_apis/wit/attachments/${G(3)}?fileName=codes.xlsx&download=true`,
      },
    ]);
    expect(item.branches).toEqual(["feature/9012-retry"]);
    expect(item.pulls).toEqual([
      {
        id: 1493,
        repositoryId: "r1",
        repository: "shop-api",
        project: "Payments",
        title: "Retry cards",
        status: "active",
        head: "c1".repeat(20),
        approvals: 1,
        reviewers: 2,
        url: `${BASE}/Payments/_git/shop-api/pullrequest/1493`,
      },
      { id: 1500, error: expect.any(String) },
    ]);
  });

  it("reads only the ten pull requests linked last, and counts the rest", async () => {
    const pullLink = (_: unknown, i: number) => artifact("Pull Request", `PullRequestId/${G(1)}%2F${G(2)}%2F${i + 1}`);
    const { pulls, morePulls } = await read({
      items: { 9012: { fields: fields("Story", "Retry", "Active"), relations: Array.from({ length: 12 }, pullLink) } },
    });
    expect([pulls[0]?.id, pulls.length, morePulls]).toEqual([3, 10, 2]);
  });

  it("is shown with its other links when one is broken or names no pull request it can read", async () => {
    const at = `${G(1)}%2F${G(2)}%2F`;
    const answers = azure({
      items: {
        9012: {
          fields: fields("Story", "Retry", "Active"),
          relations: [
            artifact("Branch", `Ref/${at}GBfix-100%`),
            artifact("Pull Request", `PullRequestId/x%3Fy%2F..%2F5`),
            artifact("Pull Request", `PullRequestId/${at}7`),
          ],
        },
      },
    });
    const item = await readItem(KEY, "Basic x", answers.get, { states: new Map(), you: new Map() });
    expect(item.branches).toEqual(["fix-100%"]);
    expect([item.pulls.map((p) => p.id), item.morePulls]).toEqual([[7], 1]);
    expect(answers.asked.filter((url) => url.includes("pullRequests"))).toHaveLength(1);
  });

  it("says someone is mentioned in Markdown text, where Azure DevOps sends no name", async () => {
    const item = await read({
      items: {
        9012: {
          fields: fields("Story", "Retry", "Active", { "System.Description": `Ask @<${G(8)}> first` }),
          multilineFieldsFormat: { "System.Description": "markdown" },
        },
      },
    });
    expect(item.description).toEqual({ format: "markdown", text: "Ask @someone first", kept: `Ask @<${G(8)}> first` });
  });

  it.each([/workitemtypes/, /connectionData/])("is shown, and says why, when %s can't be read", async (down) => {
    const items = { 9012: { fields: fields("Story", "Retry", "Active") } };
    expect(await read({ items, down })).toMatchObject({ title: "Retry", failed: expect.stringContaining("503") });
    expect(await read({ items })).toMatchObject({ category: "inProgress", failed: null });
  });

  it("is shown without its discussion or tasks when only those can't be read", async () => {
    const items = { 9012: { fields: fields("Story", "Retry", "Active"), relations: [link("Forward", 9106)] } };
    const item = await read({ items, down: /comments|batch/ });
    expect(item.title).toBe("Retry");
    expect(item.comments).toEqual({ error: expect.stringContaining("503") });
    expect(item.related).toEqual({ error: expect.stringContaining("503") });
  });

  it("is shown in a state its project no longer has", async () => {
    const item = await read({ items: { 9012: { fields: fields("Story", "Retry", "Parked") } } });
    expect(item).toMatchObject({ state: "Parked", category: null });
  });

  it("has no description when its text was only cleared", async () => {
    const description = async (html: string) =>
      (await read({ items: { 9012: { fields: fields("Story", "Retry", "New", { "System.Description": html }) } } }))
        .description?.text ?? null;
    expect(await description("<div><br>&nbsp;</div>")).toBeNull();
    const picture = '<div><img src="https://dev.azure.com/a"></div>';
    expect(await description(picture)).toBe(picture);
  });

  it("has no parent when you may not see it", async () => {
    const item = await read({
      items: { 9012: { fields: fields("Task", "Retry", "Doing"), relations: [link("Reverse", 8801)] } },
    });
    expect(item.related).toEqual({ parent: null, children: [] });
  });

  it("asks who you are again after that failed", async () => {
    const items = { 9012: { fields: fields("Task", "Retry", "Doing", { "System.AssignedTo": sam }) } };
    const known = { states: new Map(), you: new Map() };
    const down = azure({ items, down: /connectionData/ });
    expect((await readItem(KEY, "Basic x", down.get, known)).assigned).toEqual({ name: "Sam", id: G(9) });
    expect((await readItem(KEY, "Basic x", azure({ items }).get, known)).assigned).toMatchObject({ you: true });
  });

  it("isn't there when Azure DevOps says so", async () => {
    await expect(read({ items: {} })).rejects.toThrow("404");
  });
});

describe("a picture in an item's text", () => {
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const answer = (body: Buffer) => {
    const asked: [string, unknown][] = [];
    const get = (async (url: string, init: RequestInit) => {
      asked.push([url, (init.headers as Record<string, string>).Authorization]);
      return new Response(new Uint8Array(body), { headers: { "content-type": "application/octet-stream" } });
    }) as typeof fetch;
    return { get, asked };
  };

  it("is read from the organization's own attachments, wherever in it the text points", async () => {
    const { get, asked } = answer(png);
    for (const src of [
      `${BASE}/${G(1)}/_apis/wit/attachments/${G(2)}?fileName=a.png`,
      `https://shop.visualstudio.com/Payments/_apis/wit/attachments/${G(2)}`,
    ]) {
      expect(await itemPicture("shop", src, "Basic x", get)).toBe(`data:image/png;base64,${png.toString("base64")}`);
    }
    const at = `${BASE}/_apis/wit/attachments/${G(2)}?api-version=7.1`;
    expect(asked).toEqual([
      [at, "Basic x"],
      [at, "Basic x"],
    ]);
  });

  it("is read from a pull request's attachments too, where its comments keep theirs", async () => {
    const { get, asked } = answer(png);
    const at = `_apis/git/repositories/${G(3)}/pullRequests/1482/attachments/two%20lines.png`;
    for (const src of [`https://shop.visualstudio.com/${G(1)}/${at}`, `${BASE}/Payments/${at}`])
      expect(await itemPicture("shop", src, "Basic x", get)).toBe(`data:image/png;base64,${png.toString("base64")}`);
    const read = [`${BASE}/${at}?api-version=7.1`, "Basic x"];
    expect(asked).toEqual([read, read]);
  });

  it("isn't asked for anywhere else, so the sign-in never leaves Azure DevOps", async () => {
    const { get, asked } = answer(png);
    for (const src of [
      `https://evil.example/_apis/wit/attachments/${G(2)}`,
      `https://dev.azure.com.evil.example/shop/_apis/wit/attachments/${G(2)}`,
      `https://dev.azure.com/other/_apis/wit/attachments/${G(2)}`,
      `https://dev.azure.com@evil.example/shop/_apis/wit/attachments/${G(2)}`,
      `http://dev.azure.com/shop/_apis/wit/attachments/${G(2)}`,
      `https://evil.example/shop/_apis/git/repositories/${G(3)}/pullRequests/1/attachments/a.png`,
      `${BASE}/_apis/git/repositories/${G(3)}/pullRequests/1/attachments/../threads`,
      `${BASE}/_apis/projects`,
      "data:image/svg+xml,<svg/>",
    ]) {
      await expect(itemPicture("shop", src, "Basic x", get)).rejects.toThrow("isn't in Azure DevOps");
    }
    expect(asked).toEqual([]);
  });

  it("is refused when it is no picture the window shows", async () => {
    const { get } = answer(Buffer.from("<svg onload=alert(1)>"));
    await expect(itemPicture("shop", `${BASE}/_apis/wit/attachments/${G(2)}`, "Basic x", get)).rejects.toThrow(
      "PNG, JPEG, GIF or WebP",
    );
  });
});

it("takes only an organization and an address as a picture's name", () => {
  expect(pictureOf({ organization: "shop", src: "a" })).toEqual({ organization: "shop", src: "a" });
  for (const bad of [null, { organization: "shop" }, { organization: 1, src: "a" }])
    expect(() => pictureOf(bad)).toThrow();
});

it("takes only an organization and a number as a work item's key", () => {
  expect(workItemKeyOf({ organization: "shop", id: 1, more: 1 })).toEqual({ organization: "shop", id: 1 });
  for (const bad of [null, { organization: "", id: 1 }, { organization: "shop", id: 1.5 }, { id: 1 }]) {
    expect(() => workItemKeyOf(bad)).toThrow();
  }
});

it("takes only a named mention from the window, and whether to set it aside", () => {
  const what = { organization: "shop", id: 1, comment: 5, aside: true };
  expect(setAsideOf({ ...what, more: 1 })).toEqual(what);
  for (const wrong of [null, { ...what, id: "1" }, { ...what, comment: 1.5 }, { ...what, aside: "yes" }])
    expect(() => setAsideOf(wrong)).toThrow();
});
