import { existsSync, mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { KnownItem, WorkItemRow } from "../../src/protocol.js";
import { type WorkCopy, workCopyFile } from "../../src/work/work-copy.js";

const item: WorkItemRow = {
  organization: "shop",
  project: "Payments",
  id: 9012,
  type: "User Story",
  title: "Retry declined card payments",
  state: "Active",
  category: "inProgress",
  sprint: "Payments\\Sprint 51",
  changed: "2026-01-20T08:00:00Z",
  url: "https://dev.azure.com/shop/Payments/_workitems/edit/9012",
};
const at = "2026-01-20T09:12:00.000Z";
const work = {
  id: 1,
  type: "Story",
  title: "Cards",
  state: "New",
  category: "proposed" as const,
  changed: at,
  url: "",
};
const name = { id: "s1", name: "Sprint 1", path: "shop", start: null, finish: null, when: "current" as const };
const task = { ...work, id: 2, assigned: { name: "Ana", me: false }, blocked: false, column: "To do" };
const sprint = {
  at,
  read: {
    team: { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Checkout" },
    sprints: [name],
    sprint: {
      ...name,
      days: null,
      stillBefore: "2026-01-15",
      columns: [{ name: "To do", done: false, takes: { Task: "New" } }],
      next: { Task: { New: ["Done"] } },
      items: [{ ...work, assigned: null, blocked: false, column: null, tasks: [task], epic: null }],
    },
  },
};
const near = { organization: "shop", id: 9, type: "Task", title: "Near", state: "New", category: null, assigned: null };
const html = { format: "html", text: "Words" } as const;
const opened: KnownItem = {
  at,
  item: {
    ...near,
    project: "Payments",
    rev: 2,
    sprint: "Payments",
    createdBy: { name: "Ana", you: true },
    description: html,
    criteria: null,
    steps: null,
    severity: null,
    foundIn: null,
    remaining: 2,
    related: { parent: { ...near, criteria: html }, children: [] },
    comments: [{ id: 1, author: { name: "Sam" }, text: html, created: at, edited: false, mentionsYou: true }],
    branches: ["feature/9"],
    pulls: [
      {
        id: 1,
        repositoryId: "r1",
        repository: "web",
        project: "Payments",
        title: "Retry",
        status: "active",
        head: null,
        approvals: 1,
        reviewers: 2,
        url: "",
      },
      { id: 2, error: "404" },
    ],
    morePulls: 0,
    attachments: [{ name: "a.png", size: null, url: "" }],
    failed: null,
    url: "",
  },
  check: {
    at,
    pull: 1,
    repositoryId: "r1",
    head: "c1",
    criteria: [{ criterion: "Once", state: "met", path: "a.ts", note: "It does." }],
  },
};
const TASK = { states: [{ name: "New", category: "proposed" as const }], next: { New: ["New"] } };
const copy: WorkCopy = {
  account: "me",
  at,
  items: [item],
  failures: [],
  sprint,
  opened: [opened],
  types: { "shop/Payments/Task": TASK },
};

function file() {
  const dir = mkdtempSync(join(tmpdir(), "kd-copy-"));
  return { dir, path: join(dir, "devops-work.json") };
}

it("gives back what was written, readable by this user only", async () => {
  const { path } = file();
  expect(await workCopyFile(path).read()).toBeNull();
  await workCopyFile(path).write(copy);
  expect(await workCopyFile(path).read()).toEqual(copy);
  expect(statSync(path).mode & 0o777).toBe(0o600);
});

it("reads a copy from before sprints were kept", async () => {
  const { path } = file();
  writeFileSync(path, JSON.stringify({ ...copy, sprint: undefined }));
  expect(await workCopyFile(path).read()).toEqual({ ...copy, sprint: null });
});

it("leaves out an opened item that isn't whole, and keeps the others", async () => {
  const { path } = file();
  const { pulls: _, ...cut } = opened.item;
  const comments = [{ ...(Array.isArray(opened.item.comments) ? opened.item.comments[0] : {}), author: null }];
  const some = [
    { at, item: cut },
    { at, item: { ...opened.item, comments } },
    { at: "today", item: opened.item },
    // From before a text was kept with whom it names.
    { at, item: { ...opened.item, description: { format: "markdown", text: "Ask @someone", named: true } } },
    opened,
  ];
  writeFileSync(path, JSON.stringify({ ...copy, opened: some }));
  expect(await workCopyFile(path).read()).toEqual(copy);
  // One from before opened items were kept.
  writeFileSync(path, JSON.stringify({ ...copy, opened: undefined }));
  expect(await workCopyFile(path).read()).toEqual({ ...copy, opened: [] });
});

it("reads a copy from before the taskboard was, without its sprint", async () => {
  const { path } = file();
  const before = { ...sprint, read: { ...sprint.read, sprint: { ...sprint.read.sprint, columns: undefined } } };
  writeFileSync(path, JSON.stringify({ ...copy, sprint: before }));
  expect(await workCopyFile(path).read()).toEqual({ ...copy, sprint: null });
});

it.each([
  ["a sprint without its team", JSON.stringify({ ...copy, sprint: { at, read: { ...sprint.read, team: null } } })],
  [
    "a sprint that says wrongly where a task can go",
    JSON.stringify({
      ...copy,
      sprint: { at, read: { ...sprint.read, sprint: { ...sprint.read.sprint, next: { Task: ["Done"] } } } },
    }),
  ],
  ["half a file", '{"account":"me","items":[{'],
  ["no list", JSON.stringify({ ...copy, items: null })],
  ["an item without a title", JSON.stringify({ ...copy, items: [{ ...item, title: undefined }] })],
  ["a state MoonVane doesn't know", JSON.stringify({ ...copy, items: [{ ...item, category: "asleep" }] })],
  ["a time that isn't one", JSON.stringify({ ...copy, at: "today" })],
])("sets a broken file aside and says where: %s", async (_, text) => {
  const { path } = file();
  writeFileSync(path, text);
  await expect(workCopyFile(path).read()).rejects.toThrow("devops-work.broken.json");
  expect(existsSync(path)).toBe(false);
  // The next launch starts without one.
  expect(await workCopyFile(path).read()).toBeNull();
});

it("deletes the copy and one set aside, after a write that is on its way", async () => {
  const { dir, path } = file();
  writeFileSync(path, "{");
  const kept = workCopyFile(path);
  await kept.read().catch(() => undefined);
  const writing = kept.write(copy);
  await kept.clear();
  await writing;
  expect(readdirSync(dir)).toEqual([]);
});

it("deletes what a write left when MoonVane was killed in the middle of it", async () => {
  const { dir, path } = file();
  writeFileSync(`${path}.moonvane.tmp`, "{");
  await workCopyFile(path).clear();
  expect(readdirSync(dir)).toEqual([]);
});
