import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { KeptEnds } from "../../src/inbox/ends.js";

const key = { organization: "shop", repositoryId: "r1", id: 7 };

it("keeps how a pull request ended for the next launch, without what this version doesn't know", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "kd-ends-")), "pull-ends.json");
  const read = async () => {
    const ends = new KeptEnds(file);
    await ends.load();
    return ends;
  };
  const ends = await read();
  expect(ends.of(key)).toBeNull();
  await ends.keep(key, "completed");
  expect((await read()).of(key)).toBe("completed");
  await ends.keep(key, null);
  expect((await read()).of(key)).toBeNull();
  writeFileSync(file, '{"shop/r1/7":"abandoned","shop/r1/8":"paused"}');
  expect((await read()).of(key)).toBe("abandoned");
  expect((await read()).of({ ...key, id: 8 })).toBeNull();
  writeFileSync(file, "[]");
  await expect(read()).rejects.toThrow("is not an object");
});
