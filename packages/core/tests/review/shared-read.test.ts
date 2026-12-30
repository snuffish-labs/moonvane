import { expect, it } from "vitest";
import { sharedRead } from "../../src/review/shared-read.js";

/** A read that the test ends itself, and the folders it was begun for. */
function reads() {
  const begun: { cwd: string; end: (said: string) => void; fail: (err: Error) => void }[] = [];
  const read = sharedRead((cwd) => new Promise<string>((end, fail) => begun.push({ cwd, end, fail })));
  return { begun, read };
}
const moment = () => new Promise((resolve) => setImmediate(resolve));

it("gives those who ask during a read the one after it, which they share", async () => {
  const { begun, read } = reads();
  const first = read("a");
  await moment();
  const later = [read("a"), read("a")];
  await moment();
  expect(begun).toHaveLength(1);
  begun[0]?.end("old");
  expect(await first).toBe("old");
  await moment();
  expect(begun).toHaveLength(2);
  begun[1]?.end("new");
  expect(await Promise.all(later)).toEqual(["new", "new"]);
});

it("reads each folder on its own", async () => {
  const { begun, read } = reads();
  const both = Promise.all([read("a"), read("b")]);
  await moment();
  expect(begun.map((b) => b.cwd)).toEqual(["a", "b"]);
  for (const b of begun) b.end(b.cwd);
  expect(await both).toEqual(["a", "b"]);
});

it("reads again after a read that failed, also for those who waited for it", async () => {
  const { begun, read } = reads();
  const first = read("a");
  await moment();
  const second = read("a");
  begun[0]?.fail(new Error("no git"));
  await expect(first).rejects.toThrow("no git");
  await moment();
  begun[1]?.end("back");
  expect(await second).toBe("back");
});
