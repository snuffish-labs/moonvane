import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claudeBranches, cloudLink, readCloudStart } from "../../../src/main/cloud/cloud-start.js";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-cloud-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);

/** A repository in `root/work` with one commit, and `origin` at `address`. */
function repository(address: string): string {
  const work = join(root, "work");
  mkdirSync(work);
  git(work, "init", "-q", "-b", "main");
  writeFileSync(join(work, "a.txt"), "a\n");
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "First");
  git(work, "remote", "add", "origin", address);
  return work;
}

/** Says what origin's `main` is, as a fetch would, and that it is the default branch. */
function fetched(work: string, at = "HEAD") {
  git(work, "update-ref", "refs/remotes/origin/main", at);
  git(work, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
}

describe("readCloudStart", () => {
  it.each([
    ["https://github.com/acme/shop-web.git", "acme/shop-web"],
    ["https://someone@github.com/acme/shop-web", "acme/shop-web"],
    ["git@github.com:acme/shop-web.git", "acme/shop-web"],
    ["ssh://git@github.com/acme/shop.web.git", "acme/shop.web"],
    ["https://dev.azure.com/contoso/My%20Shop/_git/shop-api", "dev.azure.com/contoso/my shop/shop-api"],
    ["https://user:secret@dev.azure.com/contoso/shop/_git/shop-api", "dev.azure.com/contoso/shop/shop-api"],
    ["https://contoso.visualstudio.com/shop/_git/shop-api", "dev.azure.com/contoso/shop/shop-api"],
    ["git@ssh.dev.azure.com:v3/contoso/shop/shop-api", "dev.azure.com/contoso/shop/shop-api"],
  ])("names the repository of %s", async (address, name) => {
    expect(await readCloudStart(repository(address))).toEqual({ repository: name, from: null });
  });

  it("says which branch the cloud starts from and how many commits here it doesn't have", async () => {
    const work = repository("https://github.com/acme/shop-web.git");
    fetched(work);
    expect(await readCloudStart(work)).toEqual({ repository: "acme/shop-web", from: { branch: "main", ahead: 0 } });

    git(work, "checkout", "-q", "-b", "feature");
    for (const name of ["b.txt", "c.txt"]) {
      writeFileSync(join(work, name), "x\n");
      git(work, "add", ".");
      git(work, "commit", "-q", "-m", name);
    }
    expect(await readCloudStart(work)).toEqual({ repository: "acme/shop-web", from: { branch: "main", ahead: 2 } });
  });

  it.each([
    ["https://user:secret@gitlab.com/acme/shop-web.git", "gitlab.com/acme/shop-web"],
    ["git@gitlab.com:acme/shop-web.git", "gitlab.com/acme/shop-web"],
    ["https://github.com/acme", "github.com/acme"],
    ["../elsewhere", "a folder on this computer"],
  ])("refuses the origin %s, and names it without a password", async (address, named) => {
    expect(await readCloudStart(repository(address))).toEqual({
      refused: `A cloud session clones from GitHub or Azure DevOps, and its origin is ${named}.`,
    });
  });

  it("refuses a repository without an origin, and a folder outside git", async () => {
    const work = repository("https://github.com/acme/shop-web.git");
    git(work, "remote", "remove", "origin");
    expect(await readCloudStart(work)).toEqual({
      refused: "A cloud session clones from GitHub or Azure DevOps, and this folder has no origin.",
    });
    const plain = join(root, "plain");
    mkdirSync(plain);
    expect(await readCloudStart(plain)).toEqual({
      refused: "A cloud session clones from GitHub or Azure DevOps, and this folder isn't a git repository.",
    });
  });

  it("gives git's error as the reason where git can't read the repository", async () => {
    const work = repository("https://github.com/acme/shop-web.git");
    fetched(work);
    // A branch without a commit has nothing to count from.
    git(work, "checkout", "-q", "--orphan", "empty");
    expect(await readCloudStart(work)).toEqual({
      refused: expect.stringMatching(/^git couldn't read this folder's repository: fatal: .*origin\/main\.\.HEAD/),
    });
  });
});

describe("claudeBranches", () => {
  it("lists the branches under claude/ that the clone knows on GitHub", async () => {
    const work = repository("https://github.com/acme/shop-web.git");
    fetched(work);
    expect(await claudeBranches(work)).toEqual([]);
    git(work, "update-ref", "refs/remotes/origin/claude/csv-export", "HEAD");
    git(work, "update-ref", "refs/remotes/origin/claude/eslint-10", "HEAD");
    expect(await claudeBranches(work)).toEqual(["claude/csv-export", "claude/eslint-10"]);
  });
});

describe("cloudLink", () => {
  it("fills in the task and the repository, whatever the task holds", () => {
    const task = "Add a CSV export & tests.\nKeep 100% of the #4215 rows? Yes: a=b";
    const link = new URL(cloudLink("acme/shop-web", task));
    expect(`${link.origin}${link.pathname}`).toBe("https://claude.ai/code");
    expect(link.searchParams.get("prompt")).toBe(task);
    expect(link.searchParams.get("repositories")).toBe("acme/shop-web");
    expect([...link.searchParams.keys()]).toEqual(["prompt", "repositories"]);
  });

  it("names no repository for one on Azure DevOps, which the link can't take", () => {
    const link = new URL(cloudLink("dev.azure.com/contoso/shop/shop-api", "Look"));
    expect([...link.searchParams.keys()]).toEqual(["prompt"]);
  });

  it("refuses a task too long for an address, and says how long", () => {
    expect(cloudLink("acme/shop-web", "a".repeat(7000))).toHaveLength(7059);
    expect(() => cloudLink("acme/shop-web", "å".repeat(1400))).toThrow(
      "The task is too long for claude.ai's link: 8,459 characters, and it takes 8,000. Shorten it, or run it on this computer.",
    );
  });
});
