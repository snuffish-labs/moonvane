import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { FirstRun } from "../../../src/main/setup/first-run.js";

let profile: string;
beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(), "first-run-"));
});
afterEach(() => rmSync(profile, { recursive: true, force: true }));

const launch = () => {
  const run = new FirstRun(profile, join(profile, "setup.json"));
  run.load();
  return run;
};

it("welcomes a new user until they are done, also after a quit halfway", () => {
  expect(launch().welcome()).toBe(true);
  // Other files are written in a first run too.
  writeFileSync(join(profile, "settings.json"), "{}");
  const again = launch();
  expect(again.welcome()).toBe(true);
  again.done();
  expect(again.welcome()).toBe(false);
  expect(launch().welcome()).toBe(false);
});

it("never welcomes someone who used MoonVane before there was a setup", () => {
  writeFileSync(join(profile, "settings.json"), "{}");
  expect(launch().welcome()).toBe(false);
  rmSync(join(profile, "settings.json"));
  expect(launch().welcome()).toBe(false);
});

it("says what is wrong with a file it can't read, welcomes nobody and leaves the file", () => {
  const file = join(profile, "setup.json");
  writeFileSync(file, `{"done":"yes"}`);
  const run = new FirstRun(profile, file);
  expect(() => run.load()).toThrow("doesn't say whether setup is done");
  expect(run.welcome()).toBe(false);
  expect(readFileSync(file, "utf8")).toBe(`{"done":"yes"}`);
});
