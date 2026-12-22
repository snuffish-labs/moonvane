import { existsSync, mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { WorkItemRow } from "../src/protocol.js";
import { type WorkCopy, workCopyFile } from "../src/work-copy.js";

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
const copy: WorkCopy = { account: "me", at: "2026-01-20T09:12:00.000Z", items: [item], failures: [] };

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

it.each([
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
