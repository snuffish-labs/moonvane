import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { MentionNotes, setAsideOf } from "../src/mention-notes.js";
import type { ReadDiscussion } from "../src/protocol.js";

const file = () => join(mkdtempSync(join(tmpdir(), "kd-mentions-")), "devops-mentions.json");

const FIRST = new Date("2026-12-20T09:00:00Z");
/** Comment 1 is written a minute after the first read, comment 2 two minutes after, and -1 a minute before. */
const written = (comment: number) => new Date(FIRST.getTime() + comment * 60_000).toISOString();

/** An item whose comments with these ids mention you; the last of them waits unless you have `answered`. */
const item = (id: number, mentions: number[], answered = false, organization = "shop"): ReadDiscussion => {
  const author = { name: "Anna L." };
  const last = mentions.at(-1) ?? 0;
  return {
    ...{ organization, project: "Payments", id, type: "Task", title: `Item ${id}`, with: author, url: "" },
    comments: mentions.map((c) => ({
      ...{ id: c, author, created: written(c), edited: false, mentionsYou: true },
      text: { format: "markdown", text: "@Sam?" },
    })),
    waits: answered ? "nobody" : "you",
    comment: { id: last, author, text: "@Sam?", created: written(last) },
  };
};

/** What a read says of each item, and which it just found. */
async function told(notes: MentionNotes, items: ReadDiscussion[], asked = FIRST, account = "me") {
  await notes.ask(account, ["shop"], asked);
  const read = notes.read(items);
  await read.written;
  return { items: read.items.map((d) => [d.id, d.mention]), added: read.added.map((d) => d.id) };
}

async function opened(path: string) {
  const notes = new MentionNotes(path);
  await notes.load();
  return notes;
}

/** The one discussion a read gives, as the window has it when you press Not now. */
async function only(notes: MentionNotes, read: ReadDiscussion) {
  await notes.ask("me", ["shop"], FIRST);
  const [d] = notes.read([read]).items;
  if (!d) throw new Error("no discussion");
  return d;
}

const LATER = new Date("2026-12-21T09:00:00Z");

it("takes what was written before the first read as old, and tells each later mention once, across restarts", async () => {
  const path = file();
  expect(await told(await opened(path), [item(1, [-1])])).toEqual({ items: [[1, "old"]], added: [] });
  const both = [item(1, [-1]), item(2, [1])];
  const items = [
    [1, "old"],
    [2, "new"],
  ];
  expect(await told(await opened(path), both, LATER)).toEqual({ items, added: [2] });
  expect(await told(await opened(path), both, LATER)).toEqual({ items, added: [] });
});

it("keeps an old mention old, and doesn't tell of one again, when its item leaves the read and comes back", async () => {
  const notes = new MentionNotes(file());
  await told(notes, [item(2, [1])]);
  await told(notes, []);
  expect(await told(notes, [item(1, [-1]), item(2, [1])], LATER)).toEqual({
    items: [
      [1, "old"],
      [2, "new"],
    ],
    added: [],
  });
});

it("says nothing waits once you answer, and tells of a new mention in the same discussion", async () => {
  const notes = new MentionNotes(file());
  await told(notes, [item(1, [1])]);
  expect(await told(notes, [item(1, [1], true)])).toEqual({ items: [[1, null]], added: [] });
  expect(await told(notes, [item(1, [1, 2])])).toEqual({ items: [[1, "new"]], added: [1] });
});

it("doesn't tell of an earlier mention that waits again once the later one is deleted", async () => {
  const notes = new MentionNotes(file());
  await told(notes, [item(1, [1, 2])]);
  expect((await told(notes, [item(1, [1])])).added).toEqual([]);
});

it("writes at the next read what a failed write left out", async () => {
  const path = file();
  const notes = new MentionNotes(path);
  await told(notes, []);
  rmSync(path);
  // A folder in the file's place refuses the write.
  mkdirSync(path);
  await expect(told(notes, [item(1, [1])])).rejects.toThrow();
  rmdirSync(path);
  await told(notes, []);
  expect(await told(await opened(path), [item(1, [1])], LATER)).toEqual({ items: [[1, "new"]], added: [] });
});

it("still tells of mentions while the file can't be read, and leaves the file alone", async () => {
  const path = file();
  mkdirSync(path);
  const notes = new MentionNotes(path);
  await expect(notes.load()).rejects.toThrow("EISDIR");
  expect(await told(notes, [item(1, [1])])).toEqual({ items: [[1, "new"]], added: [1] });
});

it("keeps a mention aside across a restart, until a later one comes or you take it back", async () => {
  const path = file();
  const notes = new MentionNotes(path);
  const { discussion, written: kept } = notes.setAside(await only(notes, item(1, [1])), true);
  expect(discussion.mention).toBe("aside");
  await kept;
  const after = await opened(path);
  expect(await told(after, [item(1, [1])])).toEqual({ items: [[1, "aside"]], added: [] });
  expect(await told(after, [item(1, [1, 2])])).toEqual({ items: [[1, "new"]], added: [1] });
  // What it was before Not now.
  expect(after.setAside(discussion, false).discussion.mention).toBe("new");
});

it("says that Not now isn't kept while the file can't be read, and leaves the file alone", async () => {
  const path = file();
  mkdirSync(path);
  const notes = new MentionNotes(path);
  await expect(notes.load()).rejects.toThrow("EISDIR");
  await expect(told(notes, [item(1, [1])])).resolves.toMatchObject({ added: [1] });
  const { discussion, written: kept } = notes.setAside(await only(notes, item(1, [1])), true);
  expect(discussion.mention).toBe("aside");
  await expect(kept).rejects.toThrow("until MoonVane quits");
});

it("takes only a named mention from the window, and whether to set it aside", () => {
  const what = { organization: "shop", id: 1, comment: 5, aside: true };
  expect(setAsideOf({ ...what, more: 1 })).toEqual(what);
  for (const wrong of [null, { ...what, id: "1" }, { ...what, comment: 1.5 }, { ...what, aside: "yes" }])
    expect(() => setAsideOf(wrong)).toThrow();
});

it("reads a file from before Not now", async () => {
  const path = file();
  writeFileSync(path, JSON.stringify({ account: "me", since: { shop: FIRST.toISOString() }, told: ["shop/1/1"] }));
  expect(await told(await opened(path), [item(1, [1])], LATER)).toEqual({ items: [[1, "new"]], added: [] });
});

it("starts over for another account", async () => {
  const notes = new MentionNotes(file());
  await told(notes, []);
  expect(await told(notes, [item(2, [1])], LATER, "someone else")).toEqual({ items: [[2, "old"]], added: [] });
});

it.each([
  ["half a file", '{"account":'],
  ["no account", '{"since":{},"told":[]}'],
  ["an organization without a time", '{"account":"me","since":{"shop":3},"told":[]}'],
  ["a time that isn't one", '{"account":"me","since":{"shop":"soon"},"told":[]}'],
  ["a list that isn't one", '{"account":"me","since":{},"told":3}'],
  ["a list aside that isn't one", '{"account":"me","since":{},"told":[],"aside":3}'],
])("sets %s aside and starts over", async (_, text) => {
  const path = file();
  writeFileSync(path, text);
  const notes = new MentionNotes(path);
  await expect(notes.load()).rejects.toThrow(`${path}.corrupt`);
  expect(readFileSync(`${path}.corrupt`, "utf8")).toBe(text);
  expect((await told(notes, [item(1, [-1])])).items).toEqual([[1, "old"]]);
});
