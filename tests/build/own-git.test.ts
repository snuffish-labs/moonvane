import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { withoutGitWrapper } from "../../vitest.git.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "moonvane-home-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true });
});

it("gives the tests' git none of the settings in your home folder", () => {
  writeFileSync(join(home, ".gitconfig"), "[moonvane]\n\tyours = true\n");
  vi.stubEnv("HOME", home);
  expect(execFileSync("git", ["config", "--default", "unset", "--get", "moonvane.yours"], { encoding: "utf8" })).toBe(
    "unset\n",
  );
});

it("leaves out Claude Code's wrapper around git, and keeps its guard on rm and every other folder", () => {
  const make = (folder: string, program: string) => {
    mkdirSync(join(home, folder), { recursive: true });
    writeFileSync(join(home, folder, program), "");
    return join(home, folder);
  };
  const rm = make(".claude/rm-guard/1/refuse", "rm");
  const wrapper = make(".claude/rm-guard/2", "git");
  const own = make("bin", "git");
  expect(withoutGitWrapper([rm, wrapper, own].join(":"))).toBe([rm, own].join(":"));
});
