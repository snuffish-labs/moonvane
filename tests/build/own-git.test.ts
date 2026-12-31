import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const home = mkdtempSync(join(tmpdir(), "moonvane-home-"));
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
