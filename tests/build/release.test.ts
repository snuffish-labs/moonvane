import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { planOf } from "../../scripts/release.js";

/** By hand, after v0.1.4 with two changes since, unless `over` says otherwise. */
function plan(over: Partial<Parameters<typeof planOf>[0]> = {}) {
  const since = (tag: string) => (tag === "v0.1.4" ? ["Show the running app (#12)", "Move a workspace (#11)"] : []);
  const asked = { tags: ["v0.1.4"], event: "workflow_dispatch", part: "patch", first: "0.1.0", since };
  return planOf({ ...asked, ...over });
}

describe("a release", () => {
  it("raises the last number, and lists what was merged since the one before", () => {
    const planned = plan();
    expect(planned).toMatchObject({ version: "0.1.5", before: "v0.1.4" });
    const notes = "notes" in planned ? planned.notes : "";
    expect(notes).toContain("- Show the running app (#12)\n- Move a workspace (#11)\n");
    expect(notes).toContain("compare/v0.1.4...v0.1.5");
    expect(notes).toContain("`MoonVane-0.1.5-arm64-mac.zip`");
    expect(notes).toContain("`MoonVane-0.1.5.AppImage`");
  });

  it("raises the middle number when asked, and no other word", () => {
    expect(plan({ part: "minor" })).toMatchObject({ version: "0.2.0" });
    expect(() => plan({ part: "major" })).toThrow('not "major"');
  });

  it("goes on from the highest version, not the last in the list, and passes over other tags", () => {
    const since = (tag: string) => [`since ${tag}`];
    const planned = plan({ tags: ["v0.1.10", "v0.1.9", "v0.1.2", "v9", "v1.0.0-beta"], since });
    expect(planned).toMatchObject({ version: "0.1.11", notes: expect.stringContaining("- since v0.1.10") });
  });

  it("goes out on Wednesdays as by hand", () => {
    expect(plan({ event: "schedule" })).toEqual(plan());
  });

  it("starts at the version in package.json, by hand only", () => {
    expect(plan({ tags: [] })).toMatchObject({
      version: "0.1.0",
      before: "",
      notes: expect.stringContaining("first release"),
    });
    expect(plan({ tags: [], event: "schedule" })).toEqual({ nothing: expect.stringContaining("made by hand") });
  });

  it("isn't made when nothing was merged since the last one", () => {
    const nothing = { nothing: "Nothing was merged since v0.1.4." };
    expect(plan({ since: () => [] })).toEqual(nothing);
    expect(plan({ since: () => [], event: "schedule" })).toEqual(nothing);
  });

  it("keeps its notes under what GitHub takes, and counts what it leaves out", () => {
    const planned = plan({
      since: () => Array.from({ length: 2000 }, (_, n) => `${"A long title ".repeat(8)}(#${n})`),
    });
    const notes = "notes" in planned ? planned.notes : "";
    expect(notes).toContain("- and 1600 more\n");
    expect(notes.length).toBeLessThan(125_000);
  });
});

describe("publishing", () => {
  const root = resolve(import.meta.dirname, "..", "..");
  const workflow = readFileSync(join(root, ".github", "workflows", "release.yml"), "utf8");
  const script = /^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(workflow)?.[1] ?? "";

  /** What the job says when GitHub has `tags` and the run was planned after `before`. */
  function published(tags: string[], before: string) {
    const bin = mkdtempSync(join(tmpdir(), "moonvane-gh-"));
    try {
      // GitHub's side: the tags there are, and a note of what it is asked to publish.
      writeFileSync(join(bin, "gh"), '#!/bin/sh\nif [ "$1" = api ]; then echo "$TAGS"; else echo "gh $*"; fi\n', {
        mode: 0o755,
      });
      const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, TAGS: tags.join("\n") };
      const run = { GITHUB_REPOSITORY: "o/r", GITHUB_SHA: "abc", VERSION: "0.1.11", BEFORE: before, NOTES: "New" };
      return spawnSync("bash", ["-eo", "pipefail", "-c", script], { encoding: "utf8", env: { ...env, ...run } });
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  }

  it("makes the release with both files, from the commit that was built", () => {
    const { stdout, status } = published(["v0.1.10", "v0.1.9", "v9"], "v0.1.10");
    expect(status).toBe(0);
    expect(stdout).toContain(
      "gh release create v0.1.11 files/MoonVane-0.1.11-arm64-mac.zip files/MoonVane-0.1.11.AppImage",
    );
    expect(stdout).toContain("--target abc");
    expect(published([], "").stdout).toContain("gh release create");
  });

  it("stops when there was another release since it was planned", () => {
    const { stdout, status } = published(["v0.1.10", "v0.2.0"], "v0.1.10");
    expect(status).toBe(1);
    expect(stdout).toContain("v0.2.0 came after this run was planned");
    expect(stdout).not.toContain("gh release create");
  });
});
