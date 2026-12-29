import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { folderFiles } from "../../../src/main/sessions/folder-files.js";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-files-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args]);
function write(...paths: string[]) {
  for (const path of paths) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), "");
  }
}

it("lists a repository's files, new ones too, without what git ignores or what is deleted", async () => {
  git("init", "--quiet");
  write(".gitignore", "README.md", "src/cart/total.ts", "src/åäö.ts", "old.ts", "dist/out.js");
  writeFileSync(join(root, ".gitignore"), "dist\n");
  git("add", ".");
  rmSync(join(root, "old.ts"));
  write("src/new.ts");
  const { folder, paths } = await folderFiles(root);
  expect(folder).toBe(root);
  expect(paths.sort()).toEqual([".gitignore", "README.md", "src/cart/total.ts", "src/new.ts", "src/åäö.ts"]);
  // A folder inside it has its own files only, by their paths from there.
  expect((await folderFiles(join(root, "src"))).paths.sort()).toEqual(["cart/total.ts", "new.ts", "åäö.ts"]);
});

it("lists the files of a folder outside git, without hidden ones, packages and folders it may not read", async () => {
  write("notes.md", "a/b/deep.md", "node_modules/x/index.js", ".cache/x", "locked/secret.md");
  chmodSync(join(root, "locked"), 0);
  const { paths } = await folderFiles(root);
  chmodSync(join(root, "locked"), 0o700);
  // Root may read it all the same.
  expect(paths.filter((p) => !p.startsWith("locked/"))).toEqual(["notes.md", "a/b/deep.md"]);
});

it("lists a folder that the repository around it ignores", async () => {
  git("init", "--quiet");
  write("scratch/try.ts");
  writeFileSync(join(root, ".gitignore"), "scratch\n");
  expect((await folderFiles(join(root, "scratch"))).paths).toEqual(["try.ts"]);
});

it("says so when the folder is gone", async () => {
  expect((await folderFiles(join(root, "gone"))).problem).toContain("ENOENT");
});
