import { execFileSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CardBroker } from "@kladler/core";
import { describe, expect, it } from "vitest";
import { AUTO_ALLOWED_TOOLS, WHY_TOOL } from "../../../src/server/agent/permissions.js";
import type { DecisionRecord } from "../../../src/server/decisions/records.js";
import { repoPath, rowsIn, why } from "../../../src/server/decisions/why.js";
import { tempDir } from "../helpers.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", ...args], { encoding: "utf8" }).trim();

const rec = (over: Partial<DecisionRecord> = {}): DecisionRecord => ({
  schema: 1,
  id: "0001",
  topic: "toolbar",
  status: "active",
  date: "2026-12-04",
  session: null,
  mockup: { screen: "toolbar.html", contractVersion: 1, path: "0001-toolbar/mockup.html" },
  pick: {
    choices: ["b"],
    labels: { b: "Icons" },
    recommended: ["a"],
    followedRecommendation: false,
    message: "Icons read faster",
    comments: [{ selector: "#save", note: "keep it dark" }],
    fields: { scores: { b: { speed: 4, fit: 3 } } },
  },
  rows: [
    {
      id: "save",
      region: "Toolbar",
      label: "Save",
      look: "dark",
      content: "",
      lines: 1,
      replaces: "",
      selector: "#save-btn",
    },
    { id: "undo", region: "Toolbar", label: "Undo", look: "light", content: "", lines: 1, replaces: "" },
  ],
  compare: null,
  code: { agreedHead: null, approvedHead: null, files: ["src/toolbar.tsx"] },
  ...over,
});

/** A repo where the toolbar build happened between the agreed commit and the commit that added the record. */
function repo() {
  const root = tempDir();
  git(root, "init", "-q");
  const file = join(root, "src", "toolbar.tsx");
  mkdirSync(join(root, "src"));
  writeFileSync(file, "line 1\nline 2\nline 3\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "start");
  const agreed = git(root, "rev-parse", "HEAD");
  writeFileSync(file, 'line 1\n<button id="save-btn">Save</button>\nline 3\n');
  git(root, "commit", "-qam", "build");
  const dir = join(root, "docs", "decisions");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "0001-toolbar.json"),
    JSON.stringify(rec({ code: { agreedHead: agreed, approvedHead: null, files: ["src/toolbar.tsx"] } })),
  );
  writeFileSync(join(dir, "0001-toolbar.md"), "# 0001. toolbar\n");
  writeFileSync(join(dir, "0000-legacy.md"), "# 0000. legacy\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "record");
  writeFileSync(file, 'line 1\n<button id="save-btn">Save</button>\nlater change\n');
  git(root, "commit", "-qam", "later");
  return { root };
}

describe("server/why.ts", () => {
  it("keeps paths inside the repository", () => {
    expect(repoPath("/r", "/r/src", "a.ts")).toBe("src/a.ts");
    expect(repoPath("/r", "/r", "../x")).toBeNull();
    expect(repoPath("/r", "/r", "..")).toBeNull();
    // A name that only starts with two dots is inside the repository.
    expect(repoPath("/r", "/r", "..foo/a.ts")).toBe("..foo/a.ts");
  });

  it("finds rows whose label or selector name is in the text", () => {
    expect(rowsIn(rec(), '<button id="save-btn">').map((r) => r.id)).toEqual(["save"]);
    expect(rowsIn(rec(), "undo it").map((r) => r.id)).toEqual(["undo"]);
  });

  it("names the records that own a file, and with a line only those whose build wrote it", async () => {
    const { root } = repo();
    const file = await why(root, "src/toolbar.tsx", null);
    expect(file.records.map((r) => [r.id, r.match])).toEqual([["0001", "file"]]);
    expect(file.records[0]).toMatchObject({
      picked: ["Icons (b)"],
      recommended: ["a"],
      followed: false,
      mockup: "docs/decisions/0001-toolbar/mockup.html",
      record: "docs/decisions/0001-toolbar.md",
    });
    expect(file.legacy).toBe(1);
    // Line 2 was written by the build commit: inside agreed..record.
    const built = await why(root, "src/toolbar.tsx", 2);
    expect(built.records.map((r) => [r.id, r.match])).toEqual([["0001", "line"]]);
    expect(built.records[0]!.rows.map((r) => r.id)).toEqual(["save"]);
    // Line 3 was changed after the record was committed; line 1 before the contract was agreed.
    for (const line of [1, 3]) {
      const other = await why(root, "src/toolbar.tsx", line);
      expect(other.records.map((r) => r.match)).toEqual(["file"]);
      expect(other.note).toContain(`No record wrote line ${line}`);
    }
    const none = await why(root, "src/other.ts", null);
    expect(none.records).toEqual([]);
    expect(none.note).toContain("No active decision record lists src/other.ts.");
    expect(built.records[0]).toMatchObject({
      topic: "toolbar",
      status: "active",
      date: "2026-12-04",
      comments: [{ selector: "#save", note: "keep it dark" }],
    });
  });

  it("a repo reached through a symlink resolves paths against git's real root", async () => {
    const { root } = repo();
    const link = join(tempDir(), "link");
    symlinkSync(root, link);
    expect(repoPath(root, link, join(link, "src", "toolbar.tsx"))).toBe("src/toolbar.tsx");
    expect(repoPath(root, link, "src/not-yet.ts")).toBe("src/not-yet.ts");
    expect(repoPath(root, link, "../x.ts")).toBeNull();
  });

  it("mcp__vc__why is read-only and allowed without a card from vc's own server", async () => {
    expect(AUTO_ALLOWED_TOOLS.has(WHY_TOOL)).toBe(true);
    const broker = new CardBroker({ onCard: () => {}, onClosed: () => {} }, AUTO_ALLOWED_TOOLS);
    const r = await broker.canUseTool(WHY_TOOL, { path: "a.ts" }, {
      signal: new AbortController().signal,
      toolUseID: "t",
      mcpServer: { source: "sdk" },
    } as never);
    expect(r?.behavior).toBe("allow");
    expect(broker.cards()).toEqual([]);
  });
});
