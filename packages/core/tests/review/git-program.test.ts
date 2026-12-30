import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Every git here notes its name and stops there; only xcrun and the kind of computer are made up.
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "moonvane-git-"));
  vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

function program(folder: string, name: string, does: string): string {
  mkdirSync(join(root, folder), { recursive: true });
  const file = join(root, folder, name);
  writeFileSync(file, `#!/bin/sh\necho ${folder} >> ${join(root, `${name}s`)}\n${does}\n`);
  chmodSync(file, 0o755);
  return file;
}
const started = (name: string) =>
  existsSync(join(root, `${name}s`))
    ? readFileSync(join(root, `${name}s`), "utf8")
        .trim()
        .split("\n")
    : [];
/** A folder with xcrun comes first: it has no git, so Apple's in /usr/bin is still the first git there is. */
const path = (...folders: string[]) => vi.stubEnv("PATH", [...folders.map((f) => join(root, f)), "/usr/bin"].join(":"));
/** Starts git as every read does, in a new process of MoonVane's: what the git found said, or the launcher's version. */
async function reader() {
  const { git } = await import("../../src/review/diff.js");
  return () => git(root, ["--version"]);
}

it("starts the git behind Apple's launcher, looked up once", async () => {
  const real = program("xcode", "git", "echo real");
  program("tools", "xcrun", `[ "$*" = "--find git" ] && echo ${real}`);
  path("tools");
  const read = await reader();
  expect(await Promise.all([read(), read()])).toEqual(["real\n", "real\n"]);
  expect(await read()).toBe("real\n");
  expect(started("xcrun")).toHaveLength(1);
});

it("looks again when the git it found is gone, as after an update of Xcode", async () => {
  const real = program("xcode", "git", "echo real");
  program("tools", "xcrun", `cat ${join(root, "where")}`);
  writeFileSync(join(root, "where"), real);
  path("tools");
  const read = await reader();
  await read();
  renameSync(join(root, "xcode"), join(root, "xcode-27"));
  writeFileSync(join(root, "where"), join(root, "xcode-27", "git"));
  expect(await read()).toBe("real\n");
  expect(started("xcrun")).toHaveLength(2);
});

it("goes on with git when xcrun finds none, or names one that isn't there", async () => {
  program("tools", "xcrun", "exit 72");
  path("tools");
  const read = await reader();
  expect(await read()).toMatch(/^git version/);
  await read();
  expect(started("xcrun")).toHaveLength(1);
  vi.resetModules();
  program("tools", "xcrun", `echo ${join(root, "gone", "git")}`);
  expect(await (await reader())()).toMatch(/^git version/);
});

it("starts your own git where it comes before Apple's on the PATH, and asks xcrun nothing", async () => {
  program("homebrew", "git", "echo yours");
  program("tools", "xcrun", "exit 72");
  path("homebrew", "tools");
  expect(await (await reader())()).toBe("yours\n");
  expect(started("xcrun")).toEqual([]);
});

it("starts git as it is on another computer", async () => {
  vi.spyOn(process, "platform", "get").mockReturnValue("linux");
  program("tools", "xcrun", "exit 72");
  path("tools");
  expect(await (await reader())()).toMatch(/^git version/);
  expect(started("xcrun")).toEqual([]);
});
