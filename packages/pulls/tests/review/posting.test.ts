import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { PostingReviews } from "../../src/review/posting.js";

const pull = { organization: "shop", repositoryId: "r1", id: 7 };
const other = { ...pull, id: 8 };
const comments = ["Why?", "And here?"].map((text) => ({ path: "a.ts", line: 3, removed: false, text }));
const settles = [{ thread: 4, status: "fixed" as const }];
const newFile = () => join(mkdtempSync(join(tmpdir(), "kd-posting-")), "pull-posting.json");
/** The file as a launch of its own finds it. */
const launch = (file: string, failed = vi.fn()) => ({ reviews: new PostingReviews(file, failed), failed });

it("tells the next launch how far a review had come when MoonVane closed", async () => {
  const file = newFile();
  const { sent } = await launch(file).reviews.start(pull, comments, settles, true);
  const left = () => launch(file).reviews.left();
  expect(await left()).toMatchObject([
    { pull, comments: [], settles: [], unsure: expect.stringContaining("comment 1") },
  ]);
  await sent(2, 0);
  expect(await left()).toMatchObject([
    { comments, settles: [], unsure: expect.stringContaining("thread state 1 of 1") },
  ]);
});

it("tells the next launch that what went out had no verdict with it", async () => {
  const file = newFile();
  const { sent } = await launch(file).reviews.start(pull, comments, [], "never");
  await sent(1, 0);
  expect(await launch(file).reviews.left()).toMatchObject([{ voteless: true, unsure: expect.any(String) }]);
  await sent(2, 0);
  expect(await launch(file).reviews.left()).toMatchObject([{ voteless: true, unsure: null }]);
});

it("has the window put away a review only once it has ended, and forgets it then", async () => {
  const file = newFile();
  const { reviews } = launch(file);
  const { ended } = await reviews.start(pull, comments, settles, true);
  await (await reviews.start(other, comments, [], true)).ended(2, 0, null);
  expect((await reviews.left()).map((r) => r.pull.id)).toEqual([8]);
  await reviews.putAway();
  await ended(1, 0, "Comment 2 may be there");
  expect(await reviews.left()).toEqual([
    { pull, comments: comments.slice(0, 1), settles: [], unsure: "Comment 2 may be there" },
  ]);
  await reviews.putAway();
  expect(await launch(file).reviews.left()).toEqual([]);
});

it("says so when its file can't be read, keeps that beside it, and goes on", async () => {
  const file = newFile();
  writeFileSync(file, '[{"pull":null}]');
  const { reviews, failed } = launch(file);
  expect(await reviews.left()).toEqual([]);
  expect(failed).toHaveBeenCalledExactlyOnceWith("reading which reviews were being posted", expect.any(Error));
  expect(existsSync(`${file}.corrupt`)).toBe(true);
  await reviews.start(pull, comments, settles, true);
  expect(await launch(file).reviews.left()).toHaveLength(1);
});

it("lets the review go out when its file can't be written, and says so", async () => {
  const folder = mkdtempSync(join(tmpdir(), "kd-posting-"));
  writeFileSync(join(folder, "taken"), "");
  const { reviews, failed } = launch(join(folder, "taken", "pull-posting.json"));
  await reviews.start(pull, comments, settles, true);
  expect(failed).toHaveBeenCalledWith("keeping how far a review was posted", expect.any(Error));
});
