import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { Pull } from "@moonvane/azure-devops/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkedOf, lastTestRun, openPull } from "../../../src/main/plans/phase-checks.js";

const at = "2026-12-16T10:00:00.000Z";
const call = (id: string, command: string, sidechain = false) =>
  JSON.stringify({
    type: "assistant",
    timestamp: at,
    isSidechain: sidechain,
    message: { content: [{ type: "tool_use", id, name: "Bash", input: { command } }] },
  });
const result = (id: string, content: unknown, isError = false) =>
  JSON.stringify({
    type: "user",
    timestamp: at,
    message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }] },
  });

describe("the last test run", () => {
  it("is the last Bash call that runs tests, with its result and count", () => {
    const transcript = [
      call("a", "npm test"),
      result("a", "Tests  3 failed | 200 passed (203)", true),
      call("b", "git status"),
      result("b", "nothing to commit"),
      call("c", "npx vitest run tests/cart.test.ts"),
      result("c", [{ type: "text", text: " ✓ cart 4 passed\n Tests  212 passed (212)" }]),
      call("d", "npm run verify"),
      result("d", "ok"),
      call("e", "npm test", true),
      result("e", "Tests  1 failed", true),
      "",
    ].join("\n");
    expect(lastTestRun(transcript)).toEqual({
      command: "npx vitest run tests/cart.test.ts",
      result: "passed",
      count: 212,
      at: Date.parse(at),
    });
  });

  it("says a failed run failed", () => {
    expect(
      lastTestRun([call("a", "pytest -q"), result("a", "2 failed, 9 passed in 0.31s", true)].join("\n")),
    ).toMatchObject({
      result: "failed",
      // How many passed would read as how many failed.
      count: null,
    });
  });

  it("says a run failed when a pipe hid its exit code but its own count has failures", () => {
    const piped = [call("a", "npm test 2>&1 | tail -20"), result("a", "Tests  3 failed | 813 passed (816)")];
    expect(lastTestRun(piped.join("\n"))).toMatchObject({ result: "failed", count: null });
  });

  it("says only that tests ran where their output doesn't say for sure how they went", () => {
    const cut = [call("a", "npm test 2>&1 | tail -2"), result("a", "   Start at  15:05:57\n   Duration  7.54s")];
    expect(lastTestRun(cut.join("\n"))).toMatchObject({ result: "ran", count: null });
  });

  it("is none before the session ran tests", () => {
    expect(lastTestRun([call("a", "ls"), result("a", "src")].join("\n"))).toBeNull();
  });
});

describe("how a session's work was checked", () => {
  const edit = (id: string, name = "Edit", file = "/work/src/cart.ts") => {
    const input = name === "NotebookEdit" ? { notebook_path: file } : { file_path: file };
    return JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
  };
  const record = (...lines: string[]) => lines.join("\n");
  const checked = (transcript: string, plan: string | null = null) => checkedOf(transcript, "/work", plan);
  const passed = "Tests  212 passed (212)";

  it("says tests passed, and how many, when a run started after the last edit", () => {
    const transcript = record(
      call("a", "npm test"),
      result("a", "Tests  3 failed | 200 passed (203)", true),
      edit("b"),
      result("b", "The file was updated"),
      call("c", "npm test"),
      result("c", passed),
      call("d", "git status"),
      result("d", "nothing to commit"),
    );
    expect(checked(transcript)).toEqual({ tests: "passed", count: 212 });
  });

  it("says only that tests ran where the runner's output doesn't say for sure how they went", () => {
    const edited = [edit("a", "Write"), result("a", "File created")];
    expect(checked(record(...edited, call("b", "go test ./..."), result("b", "ok")))).toEqual({ tests: "ran" });
    // Two packages each printed a summary, and a pipe hid the exit code: one of them may have failed.
    const two = "Tests  4 passed (4)\nTests  1 failed | 2 passed (3)";
    expect(checked(record(...edited, call("b", "npm test 2>&1 | tail -20"), result("b", two)))).toEqual({
      tests: "ran",
    });
  });

  it("says no test ran since the last edit, also when one ran before it or none ran at all", () => {
    const after = record(call("a", "npm test"), result("a", passed), edit("b"), result("b", "The file was updated"));
    expect(checked(after)).toEqual({ tests: "none" });
    expect(checked(record(edit("a", "NotebookEdit"), result("a", "Updated cell 2")))).toEqual({ tests: "none" });
  });

  it("says the last run failed, also when its command exited 0 but its own count has failures", () => {
    const edited = [edit("a"), result("a", "The file was updated")];
    expect(
      checked(record(...edited, call("b", "npm test"), result("b", "Tests  1 failed | 9 passed (10)", true))),
    ).toEqual({
      tests: "failed",
    });
    expect(
      checked(record(...edited, call("b", "npm test | tail -5"), result("b", "Tests  1 failed | 9 passed (10)"))),
    ).toEqual({ tests: "failed" });
  });

  it("doesn't count an edit that didn't go through", () => {
    const transcript = record(
      edit("a"),
      result("a", "The file was updated"),
      call("b", "npm test"),
      result("b", passed),
      edit("c"),
      result("c", "String to replace not found in file", true),
    );
    expect(checked(transcript)).toEqual({ tests: "passed", count: 212 });
  });

  it("counts a run after the edit it was sent with in one message, whose results come after both", () => {
    const done = [result("a", "The file was updated"), result("b", passed)];
    expect(checked(record(edit("a"), call("b", "npm test"), ...done))).toEqual({ tests: "passed", count: 212 });
    expect(checked(record(call("b", "npm test"), edit("a"), ...done))).toEqual({ tests: "none" });
  });

  it("counts only the files in the session's folder as edits", () => {
    const tested = [edit("a"), result("a", "The file was updated"), call("b", "npm test"), result("b", passed)];
    const outside = record(
      ...tested,
      edit("c", "Write", "/tmp/pr-body.md"),
      result("c", "File created"),
      edit("d", "Edit", "/work-two/notes.md"),
      result("d", "The file was updated"),
    );
    expect(checked(outside)).toEqual({ tests: "passed", count: 212 });
    expect(checked(record(edit("a", "Write", "/tmp/pr-body.md"), result("a", "File created")))).toBeNull();
    const inside = record(...tested, edit("c", "Write", "docs/notes.md"), result("c", "File created"));
    expect(checked(inside)).toEqual({ tests: "none" });
  });

  it("doesn't count the boxes a phase ticks in its plan once its tests passed", () => {
    const tick = [edit("c", "Edit", "/work/docs/export.md"), result("c", "The file was updated")];
    const phase = record(edit("a"), result("a", "Updated"), call("b", "npm test"), result("b", passed), ...tick);
    expect(checked(phase, "/work/docs/export.md")).toEqual({ tests: "passed", count: 212 });
    expect(checked(phase, "/work/docs/other.md")).toEqual({ tests: "none" });
    expect(checked(record(...tick), "/work/docs/export.md")).toBeNull();
  });

  it("is nothing for a session that edited no file", () => {
    expect(checked(record(call("a", "npm test"), result("a", passed)))).toBeNull();
    expect(checked("")).toBeNull();
  });
});

function repo(remote: string | null): string {
  const cwd = mkdtempSync(join(tmpdir(), "phase-checks-"));
  execFileSync("git", ["init", "-q", cwd]);
  if (remote) execFileSync("git", ["-C", cwd, "remote", "add", "origin", remote]);
  return cwd;
}

const pull = {
  id: 48,
  organization: "acme",
  project: "shop",
  source: "checkout",
  repository: "shop web",
  url: "https://dev.azure.com/acme/shop/pr/48",
} as Pull;

describe("the open pull request", () => {
  it("is the user's own in Azure DevOps from this branch and repository", async () => {
    const cwd = repo("https://dev.azure.com/acme/shop/_git/shop%20web");
    expect(await openPull(cwd, "checkout", [pull])).toEqual({ number: 48, url: pull.url });
    expect(await openPull(cwd, "receipts", [pull])).toBe("none");
  });

  it.each([
    "https://me@dev.azure.com/acme/Shop/_git/shop%20web",
    "git@ssh.dev.azure.com:v3/acme/shop/shop%20web",
    "https://acme.visualstudio.com/DefaultCollection/shop/_git/shop%20web",
    "acme@vs-ssh.visualstudio.com:v3/acme/shop/shop%20web",
  ])("is found by the address %s", async (remote) => {
    expect(await openPull(repo(remote), "checkout", [pull])).toEqual({ number: 48, url: pull.url });
  });

  it("is found where the address leaves the project out, as it has the repository's name", async () => {
    const same = { ...pull, project: "shop web" };
    expect(await openPull(repo("https://dev.azure.com/acme/_git/shop%20web"), "checkout", [same])).toEqual({
      number: 48,
      url: pull.url,
    });
  });

  it.each([
    "https://dev.azure.com/acme/shop/_git/web",
    "https://dev.azure.com/acme/billing/_git/shop%20web",
    "https://acme@dev.azure.com/acme-legacy/shop/_git/shop%20web",
  ])("is never one of another repository, project or organization: %s", async (remote) => {
    expect(await openPull(repo(remote), "checkout", [pull])).toBe("none");
  });

  it("can't tell while signed out of Azure DevOps, or without a remote it knows", async () => {
    expect(await openPull(repo("https://dev.azure.com/acme/shop/_git/shop%20web"), "checkout", null)).toBeNull();
    expect(await openPull(repo(null), "checkout", [pull])).toBeNull();
    expect(await openPull(repo("https://git.example.com/shop.git"), "checkout", [pull])).toBeNull();
  });
});

/** A `gh` first on the PATH that says `out` and `err`, and ends with `code`. */
function ghSays({ out = "", err = "", code = 0 }: { out?: string; err?: string; code?: number }) {
  const bin = mkdtempSync(join(tmpdir(), "phase-gh-"));
  const script = `#!${process.execPath}
const asked = process.argv.slice(2).join(" ");
if (asked !== "pr view checkout --json number,url,state") throw new Error("asked " + asked);
process.stdout.write(${JSON.stringify(out)});
process.stderr.write(${JSON.stringify(err)});
process.exitCode = ${code};
`;
  writeFileSync(join(bin, "gh"), script, { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
}

describe("the open pull request on GitHub", () => {
  afterEach(() => vi.unstubAllEnvs());
  const url = "https://github.com/acme/shop/pull/12";
  const found = () => openPull(repo("https://github.com/acme/shop.git"), "checkout", null);

  it("is the one gh finds for the branch, while it is open", async () => {
    ghSays({ out: JSON.stringify({ number: 12, url, state: "OPEN" }) });
    expect(await found()).toEqual({ number: 12, url });
    ghSays({ out: JSON.stringify({ number: 12, url, state: "MERGED" }) });
    expect(await found()).toBe("none");
  });

  it("is none when gh says so, and unknown when gh can't tell", async () => {
    ghSays({ err: 'no pull requests found for branch "checkout"', code: 1 });
    expect(await found()).toBe("none");
    ghSays({ err: "To get started with GitHub CLI, please run: gh auth login", code: 4 });
    expect(await found()).toBeNull();
  });
});
