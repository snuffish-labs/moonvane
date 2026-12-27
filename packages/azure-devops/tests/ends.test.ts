import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { askEnd, endKey, readEnds, writeEnds } from "../src/ends.js";

const key = { organization: "shop", repositoryId: "r1", id: 7 };
const answering = (body: unknown) => (async () => Response.json(body)) as unknown as typeof fetch;

describe("how a pull request you reviewed ended", () => {
  it.each([
    ["completed", "completed"],
    ["abandoned", "abandoned"],
    ["active", "left"],
  ])("is asked of Azure DevOps: %s is %s", async (status, end) => {
    expect(await askEnd(key, "Bearer t", answering({ status }))).toBe(end);
  });

  it("isn't guessed when Azure DevOps gives no status", async () => {
    await expect(askEnd(key, "Bearer t", answering({}))).rejects.toThrow("gave pull request 7 no status");
  });

  it("is kept for the next launch, without what this version doesn't know", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "kd-ends-")), "pull-ends.json");
    expect(await readEnds(file)).toEqual({});
    await writeEnds(file, { [endKey(key)]: "completed" });
    expect(await readEnds(file)).toEqual({ "shop/r1/7": "completed" });
    writeFileSync(file, '{"shop/r1/7":"abandoned","shop/r1/8":"paused"}');
    expect(await readEnds(file)).toEqual({ "shop/r1/7": "abandoned" });
    writeFileSync(file, "[]");
    await expect(readEnds(file)).rejects.toThrow("is not an object");
  });
});
