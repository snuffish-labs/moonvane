import { expect, it } from "vitest";
import { mentionsIn } from "../src/mentions.js";
import { postComment, replyToOf, type SentBefore } from "../src/write.js";

const ANNA = "00000000-0000-4000-8000-000000000008";
const YOU = "00000000-0000-4000-8000-000000000009";
const ITEM = { organization: "shop", project: "Pay ments", id: 9012 };

type Said = { id: number; text: string; createdBy: { id: string } };

/** An item's discussion in Azure DevOps. `post` says how it answers a new comment; by default it takes it. */
function discussion(post?: (add: () => void) => Response) {
  const said: Said[] = [{ id: 1, text: "<div>Now?</div>", createdBy: { id: ANNA } }];
  const posts: { url: string; body: unknown }[] = [];
  let down = false;
  const page = (url: string) => {
    const from = Number(/continuationToken=(\d+)/.exec(url)?.[1] ?? 0);
    const comments = said.toReversed().slice(from, from + 50);
    return Response.json({ comments, ...(from + 50 < said.length && { continuationToken: String(from + 50) }) });
  };
  const get = (async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { text: string };
      posts.push({ url, body });
      const add = () => said.push({ id: said.length + 1, text: body.text, createdBy: { id: YOU } });
      if (post) return post(add);
      add();
      return Response.json({ id: said.length });
    }
    if (down) throw new TypeError("fetch failed");
    return page(url);
  }) as typeof fetch;
  return { get, said, posts, goDown: () => (down = true), comeBack: () => (down = false) };
}

const send = (get: typeof fetch, text: string, before: SentBefore | null = null, mentions = [] as never[]) =>
  postComment(ITEM, { draft: "d", text, mentions }, before, YOU, "Basic x", get);

it("sends the text as it was typed, once, with nobody's HTML in it", async () => {
  const { get, posts } = discussion();
  expect(await send(get, 'Is 1 < 2 & "so"?\n\n<b>Yes</b>')).toEqual({ state: "sent" });
  expect(posts).toEqual([
    {
      url: "https://dev.azure.com/shop/Pay%20ments/_apis/wit/workItems/9012/comments?format=html&api-version=7.1-preview.4",
      body: { text: "<div>Is 1 &lt; 2 &amp; &quot;so&quot;?<br><br>&lt;b&gt;Yes&lt;/b&gt;</div>" },
    },
  ]);
});

it("keeps indents and spaces, which HTML would drop", async () => {
  const { get, posts } = discussion();
  await send(get, "retry:\n  max:  3\n\tor");
  expect(posts[0]?.body).toEqual({
    text: "<div>retry:<br>&nbsp;&nbsp;max: &nbsp;3<br>&nbsp;&nbsp;&nbsp;&nbsp;or</div>",
  });
});

it("names nobody when it can't tell who is meant", () => {
  const anna = { id: ANNA, name: "Anna" };
  expect(mentionsIn("@Anna-Lena, can you?", [anna])).toEqual([]);
  expect(mentionsIn("@Anna, can you?", [anna, { id: YOU, name: "Anna" }])).toEqual([]);
  // The same person twice is one.
  expect(mentionsIn("@Anna, can you?", [anna, { ...anna }])).toEqual([{ ...anna, at: 0 }]);
});

it("names people the way Azure DevOps knows them, and only those the text names", async () => {
  const people = [
    { id: ANNA, name: "Anna L." },
    { id: "00000000-0000-4000-8000-000000000007", name: "Anna" },
    { id: YOU, name: "Sam" },
  ];
  const text = "@Anna L. it is. @Annabel knows more, not sam@Sam";
  const mentions = mentionsIn(text, people);
  expect(mentions).toEqual([{ ...people[0], at: 0 }]);
  const { get, posts } = discussion();
  await postComment(ITEM, { draft: "d", text, mentions }, null, YOU, "Basic x", get);
  expect(posts[0]?.body).toEqual({
    text: `<div><a href="#" data-vss-mention="version:2.0,${ANNA}">@Anna L.</a> it is. @Annabel knows more, not sam@Sam</div>`,
  });
});

it("doesn't name Anna where the text says one of two people called Anna L.", async () => {
  const people = [
    { id: YOU, name: "Anna L." },
    { id: "00000000-0000-4000-8000-000000000007", name: "Anna L." },
    { id: ANNA, name: "Anna" },
  ];
  const text = " @Anna L. and @Anna ";
  const { get, posts } = discussion();
  await postComment(ITEM, { draft: "d", text, mentions: mentionsIn(text, people) }, null, YOU, "Basic x", get);
  expect(posts[0]?.body).toEqual({
    text: `<div>@Anna L. and <a href="#" data-vss-mention="version:2.0,${ANNA}">@Anna</a></div>`,
  });
});

it("knows its comment again when Azure DevOps writes the letters as numbers", async () => {
  const { get, said } = discussion(() => {
    said.push({ id: 2, text: "<div>Caf&#233;&#160;&#x1F600; it&apos;s</div>", createdBy: { id: YOU } });
    throw new TypeError("fetch failed");
  });
  expect(await send(get, "Café 😀 it's")).toEqual({ state: "sent" });
});

it("finds what was sent as someone else before, and doesn't send it again as you", async () => {
  const { get, said, posts } = discussion(() => {
    throw new TypeError("fetch failed");
  });
  const before: SentBefore = { tries: [{ html: "<div>Yes</div>", you: ANNA }], after: 1 };
  const second = await send(get, "Yes", before);
  if (second.state !== "unsure") throw new Error(second.state);
  expect(posts).toHaveLength(1);
  said.push({ id: 2, text: "<div>Yes</div>", createdBy: { id: ANNA } });
  expect(await send(get, "Yes", second.before)).toEqual({ state: "arrived" });
  expect(posts).toHaveLength(1);
});

it("says it was sent when no answer came but the comment is there", async () => {
  const lost = discussion((add) => {
    add();
    throw new DOMException("timed out", "TimeoutError");
  });
  expect(await send(lost.get, "In the  customer's.\nYes")).toEqual({ state: "sent" });
  const gateway = discussion((add) => {
    add();
    return new Response("", { status: 502 });
  });
  expect(await send(gateway.get, "Yes")).toEqual({ state: "sent" });
});

it("looks for the comment before it sends the same one again", async () => {
  let arrive = () => {};
  const { get, posts, goDown, comeBack } = discussion((add) => {
    arrive = add;
    goDown();
    throw new TypeError("fetch failed");
  });
  const first = await send(get, "Yes");
  if (first.state !== "unsure") throw new Error(first.state);
  // Still away: it can't tell, so it doesn't send.
  await expect(send(get, "Yes", first.before)).rejects.toThrow("fetch failed");
  expect(posts).toHaveLength(1);
  arrive();
  comeBack();
  expect(await send(get, "Yes", first.before)).toEqual({ state: "sent" });
  expect(posts).toHaveLength(1);
});

it("doesn't send a changed text when the first one did arrive, and says so", async () => {
  const { get, posts, goDown, comeBack } = discussion((add) => {
    add();
    goDown();
    throw new TypeError("fetch failed");
  });
  const first = await send(get, "Yes");
  if (first.state !== "unsure") throw new Error(first.state);
  comeBack();
  expect(await send(get, "Yes, both", first.before)).toEqual({ state: "arrived" });
  expect(posts).toHaveLength(1);
});

it("finds a comment that many others have followed since", async () => {
  const { get, said, posts } = discussion((add) => {
    add();
    throw new TypeError("fetch failed");
  });
  const before = { tries: [{ html: "<div>Yes</div>", you: YOU }], after: 1 };
  said.push({ id: 2, text: "<div>Yes</div>", createdBy: { id: YOU } });
  for (let id = 3; id < 120; id++) said.push({ id, text: "Built", createdBy: { id: ANNA } });
  expect(await send(get, "Yes", before)).toEqual({ state: "sent" });
  expect(posts).toEqual([]);
});

it("sends again once it has seen that the first one never arrived", async () => {
  let times = 0;
  const { get, said, posts } = discussion((add) => {
    if (++times === 1) throw new TypeError("fetch failed");
    add();
    return Response.json({});
  });
  const first = await send(get, "Yes");
  if (first.state !== "unsure") throw new Error(first.state);
  // Somebody else saying the same is not yours.
  said.push({ id: 5, text: "Yes", createdBy: { id: ANNA } });
  expect(await send(get, "Yes", first.before)).toEqual({ state: "sent" });
  expect(posts).toHaveLength(2);
});

it("says when the sign-in may read but not write", async () => {
  const answers = { 401: "any", 403: "item" };
  for (const [status, mayNot] of Object.entries(answers)) {
    const { get } = discussion(() => new Response("", { status: Number(status) }));
    expect(await send(get, "Yes")).toMatchObject({ state: "refused", mayNot });
  }
  const { get } = discussion(() => Response.json({ message: "Too long" }, { status: 400 }));
  expect(await send(get, "Yes")).toMatchObject({
    state: "refused",
    mayNot: null,
    error: expect.stringContaining("Too long"),
  });
});

it("doesn't take a sign-in that has just run out for one without the right", async () => {
  const { get, goDown } = discussion(() => {
    goDown();
    return new Response("", { status: 401 });
  });
  expect(await send(get, "Yes")).toMatchObject({ state: "refused", mayNot: null });
});

it("sends nothing when the discussion can't be read first", async () => {
  const { get, posts, goDown } = discussion();
  goDown();
  await expect(send(get, "Yes")).rejects.toThrow("fetch failed");
  expect(posts).toEqual([]);
});

it("takes from the window only a text and people who can be named", () => {
  const mentions = [{ id: ANNA, name: "Anna L.", at: 0 }];
  expect(replyToOf({ draft: "d", text: "@Anna L. yes", mentions, more: 1 })).toEqual({
    draft: "d",
    text: "@Anna L. yes",
    mentions,
  });
  for (const bad of [
    null,
    { text: "Yes", mentions: [] },
    { draft: "d", text: "  ", mentions: [] },
    { draft: "d", text: "Yes" },
    { draft: "d", text: "@Anna L. yes", mentions: [{ id: '"><script>', name: "Anna L.", at: 0 }] },
    // Somebody the text doesn't name would get an email the sheet doesn't show.
    { draft: "d", text: "Yes", mentions },
    { draft: "d", text: "@Anna L. yes", mentions: [...mentions, ...mentions] },
    { draft: "d", text: "@Anna L. yes", mentions: [{ id: ANNA, name: "Anna L." }] },
  ])
    expect(() => replyToOf(bad)).toThrow();
});
