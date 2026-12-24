import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReadOnlyRequest } from "@moonvane/core/read-only";
import { afterEach, beforeEach, expect, it } from "vitest";
import { draftPull } from "../../../src/main/cloud/cloud-pull-draft.js";
import { DESCRIPTION_MAX, TITLE_MAX } from "../../../src/shared/cloud-pull-text.js";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "moonvane-pull-draft-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const git = (...args: string[]) =>
  execFileSync("git", ["-C", folder, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
    encoding: "utf8",
  }).trim();

function commit(file: string, text: string, message: string): string {
  writeFileSync(join(folder, file), text);
  git("add", ".");
  git("commit", "-q", "-m", message);
  return git("rev-parse", "HEAD");
}

/** A clone whose branch has one commit over `origin/main`, which changes `text`. */
function session(text = "a,b\n") {
  git("init", "-q", "-b", "main");
  commit("list.ts", "list\n", "First");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  const sha = commit("csv.ts", text, "The list exports as CSV.\n\nMoonVane: done");
  const pushed = { sha, subject: "The list exports as CSV.", at: 1, ahead: null };
  return { folder, from: "main", task: "Add a CSV export.", pushed };
}

/** Claude's host, which answers `output` and keeps what it was asked. */
function claude(output: unknown) {
  const asked: ReadOnlyRequest[] = [];
  const ask = async <T>(request: ReadOnlyRequest, parse: (value: unknown) => T) => {
    asked.push(request);
    expect(existsSync(request.cwd)).toBe(true);
    return parse({ type: "done", result: "", structuredOutput: output });
  };
  return { ask, asked };
}

it("gives Claude the task, the messages and the changed lines, and no tool", async () => {
  const { ask, asked } = claude({ title: "Export the list\nas CSV", description: "It exports.\n" });
  expect(await draftPull(session(), ask, null)).toEqual({
    title: "Export the list as CSV",
    description: "It exports.",
  });
  const [request] = asked;
  expect(request?.noTools).toBe(true);
  for (const text of ["Add a CSV export.", "The list exports as CSV.", "csv.ts", "+a,b"])
    expect(request?.prompt).toContain(text);
  expect(request?.prompt).not.toContain("MoonVane: done");
  expect(request?.prompt).not.toContain("+list");
  // It read in a folder of its own, which is gone.
  expect(request?.cwd).not.toBe(folder);
  expect(existsSync(request?.cwd ?? "")).toBe(false);
});

it("changes what is written as you ask, with the rest of it left", async () => {
  const { ask, asked } = claude({ title: "Export the list", description: "It exports, with tests." });
  const now = { title: "Export the list", description: "It exports." };
  await draftPull(session(), ask, { now, asked: "Mention the tests" });
  for (const text of ["<asked>\nMention the tests", "<description>\nIt exports.", "+a,b"])
    expect(asked[0]?.prompt).toContain(text);
});

it("says that a large change is cut", async () => {
  const { ask, asked } = claude({ title: "Add data", description: "" });
  await draftPull(session("0123456789\n".repeat(20_000)), ask, null);
  expect(asked[0]?.prompt).toContain("(the rest is cut)");
  expect(asked[0]?.prompt.length).toBeLessThan(100_000);
});

it("keeps to what Azure DevOps takes, and refuses an answer without a title", async () => {
  const its = session();
  const long = claude({ title: "t".repeat(500), description: "d".repeat(5000) });
  const draft = await draftPull(its, long.ask, null);
  expect([draft.title.length, draft.description.length]).toEqual([TITLE_MAX, DESCRIPTION_MAX]);
  await expect(draftPull(its, claude({ title: " ", description: "x" }).ask, null)).rejects.toThrow("without a title");
});

it("asks nothing before the first push, or where the start branch isn't known", async () => {
  const { ask, asked } = claude({});
  const its = session();
  await expect(draftPull({ ...its, pushed: null }, ask, null)).rejects.toThrow("Nothing is pushed yet");
  await expect(draftPull({ ...its, from: null }, ask, null)).rejects.toThrow("didn't know the branch");
  expect(asked).toEqual([]);
});
