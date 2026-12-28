import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ViewedFiles, viewedKey, viewedMarkOf } from "../../src/review/viewed.js";

const file = () => join(mkdtempSync(join(tmpdir(), "kd-viewed-")), "pull-viewed.json");
const key = { organization: "shop", repositoryId: "r1", id: 1 };

describe("the files you viewed", () => {
  it("are kept with their version until you unmark them", async () => {
    const at = file();
    const viewed = new ViewedFiles(at);
    await viewed.load();
    // At once, as V pressed fast: each write has the marks before it.
    await Promise.all([
      viewed.mark(key, [{ path: "a.ts", blob: "a1" }], true),
      viewed.mark(
        key,
        [
          { path: "gone.ts", blob: null },
          { path: "b.ts", blob: "b1" },
        ],
        true,
      ),
      viewed.mark(key, [{ path: "b.ts", blob: "b1" }], false),
    ]);
    const next = new ViewedFiles(at);
    await next.load();
    expect(next.of(key)).toEqual([
      { path: "a.ts", blob: "a1" },
      { path: "gone.ts", blob: null },
    ]);
    expect(next.of({ ...key, id: 2 })).toEqual([]);
  });

  it.each(["{ half", "[]", '{"shop/r1/1":["a.ts"]}', '{"shop/r1/1":{"a.ts":7}}'])(
    "sets a broken file aside and says where: %s",
    async (text) => {
      const at = file();
      writeFileSync(at, text);
      const viewed = new ViewedFiles(at);
      await expect(viewed.load()).rejects.toThrow(`It is set aside as ${at}.corrupt`);
      expect([existsSync(at), readFileSync(`${at}.corrupt`, "utf8")]).toEqual([false, text]);
      await viewed.mark(key, [{ path: "a.ts", blob: "a1" }], true);
      expect(JSON.parse(readFileSync(at, "utf8"))).toEqual({ "shop/r1/1": { "a.ts": "a1" } });
    },
  );

  it("still count when they can't be kept, and the next mark tries again", async () => {
    const viewed = new ViewedFiles(join(file(), "no-such-folder", "pull-viewed.json"));
    await expect(viewed.mark(key, [{ path: "a.ts", blob: "a1" }], true)).rejects.toThrow("ENOENT");
    expect(viewed.of(key)).toHaveLength(1);
    await expect(viewed.mark(key, [{ path: "b.ts", blob: "b1" }], true)).rejects.toThrow("ENOENT");
  });

  it("aren't written over what couldn't be read at launch, and join it once it can", async () => {
    const at = file();
    writeFileSync(`${at}.good`, '{"shop/r1/1":{"a.ts":"a1"}}');
    // A folder in its place stands in for a disk that refuses the read.
    mkdirSync(at);
    const viewed = new ViewedFiles(at);
    await expect(viewed.load()).rejects.toThrow("EISDIR");
    await expect(viewed.mark(key, [{ path: "b.ts", blob: "b1" }], true)).rejects.toThrow("EISDIR");
    rmdirSync(at);
    renameSync(`${at}.good`, at);
    await viewed.mark(key, [{ path: "c.ts", blob: "c1" }], true);
    expect(JSON.parse(readFileSync(at, "utf8"))).toEqual({
      "shop/r1/1": { "a.ts": "a1", "b.ts": "b1", "c.ts": "c1" },
    });
  });

  it("are forgotten once their pull request is closed, also for the next launch", async () => {
    const at = file();
    const viewed = new ViewedFiles(at);
    const other = { ...key, id: 2 };
    await viewed.mark(key, [{ path: "a.ts", blob: "a1" }], true);
    await viewed.mark(other, [{ path: "b.ts", blob: "b1" }], true);
    await viewed.keepOnly((k) => k === viewedKey(other));
    const next = new ViewedFiles(at);
    await next.load();
    expect([next.of(key), next.of(other)]).toEqual([[], [{ path: "b.ts", blob: "b1" }]]);
  });

  it("takes only a whole mark from the window", () => {
    const file = { path: "a.ts", blob: null };
    expect(viewedMarkOf({ ...key, files: [{ ...file, more: 1 }], on: true })).toEqual({ key, files: [file], on: true });
    for (const bad of [{ path: 1 }, { blob: undefined }])
      expect(() => viewedMarkOf({ ...key, files: [file, { ...file, ...bad }], on: true })).toThrow("needs its path");
    for (const bad of [{ files: file }, { on: "yes" }])
      expect(() => viewedMarkOf({ ...key, files: [file], on: true, ...bad })).toThrow("needs the files");
  });
});
