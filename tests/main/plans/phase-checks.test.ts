import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { Pull } from "@moonvane/azure-devops/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lastTestRun, openPull } from "../../../src/main/plans/phase-checks.js";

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
      passed: true,
      count: 212,
      at: Date.parse(at),
    });
  });

  it("says a failed run failed", () => {
    expect(
      lastTestRun([call("a", "pytest -q"), result("a", "2 failed, 9 passed in 0.31s", true)].join("\n")),
    ).toMatchObject({
      passed: false,
      count: 9,
    });
  });

  it("is none before the session ran tests", () => {
    expect(lastTestRun([call("a", "ls"), result("a", "src")].join("\n"))).toBeNull();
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
