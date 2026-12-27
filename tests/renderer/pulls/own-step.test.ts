import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InboxPull, PullThread } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { byNext } from "../../../src/renderer/pulls/next.js";
import { type OwnStep, stepMessage, stepOf } from "../../../src/renderer/pulls/own-step.js";

const NOW = Date.parse("2026-12-16T12:00:00Z");

const pull = (over: Partial<InboxPull> = {}): InboxPull => ({
  organization: "contoso",
  project: "Shop",
  projectId: "p",
  repository: "web",
  repositoryId: "r",
  id: 7,
  title: "Keep the cart",
  author: { id: "me", name: "Sam K" },
  created: "2026-12-14T12:00:00Z",
  draft: false,
  source: "feature/cart",
  target: "main",
  head: "abc",
  conflicts: false,
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  reviewers: [{ id: "anna", name: "Anna L", vote: 0, required: false }],
  stats: { files: 1, added: 1, removed: 0 },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "none", policies: { passed: 0, required: 0 }, list: [] },
  url: "https://dev.azure.com/contoso/Shop/_git/web/pullrequest/7",
  me: "me",
  askedAs: null,
  group: "yours",
  firstRead: null,
  toWorkThrough: 0,
  ...over,
});
const failed = pull({
  checks: {
    build: "failed",
    policies: { passed: 0, required: 1 },
    list: [{ id: "ci", name: "web-ci", about: "build", state: "failed", blocking: true }],
  },
});
const thread = (id: number, author: string, text: string, over: Partial<PullThread> = {}): PullThread => ({
  id,
  status: "active",
  path: "src/cart.ts",
  line: 12,
  removed: false,
  from: 12,
  iteration: null,
  comments: [{ id: 1, author, text, published: "2026-12-15T12:00:00Z" }],
  ...over,
});

const stepFor = (p: InboxPull) => byNext([p], NOW).map(stepOf)[0];
const told = (p: InboxPull, step: OwnStep, threads: PullThread[] = []) =>
  stepMessage(p, step, {
    target: () => Promise.resolve("refs/kladler/targets/7"),
    threads: () => Promise.resolve(threads),
  });

describe("what Claude can do about your own pull request", () => {
  it("is about the first thing in its way, and nothing a person has to do", () => {
    expect(stepFor(pull({ conflicts: true, toWorkThrough: 2 }))).toBe("solve");
    expect(stepFor(failed)).toBe("cause");
    expect(stepFor(pull({ toWorkThrough: 2 }))).toBe("answers");
    expect(stepFor(pull({ reviewers: [] }))).toBeNull();
    expect(stepFor(pull())).toBeNull();
    expect(stepFor(pull({ conflicts: true, draft: true }))).toBe("solve");
  });

  it("is nothing on a teammate's, whose branch isn't yours", () => {
    expect(stepFor(pull({ group: "waiting", askedAs: "me", source: "renovate/x", conflicts: true }))).toBeNull();
  });
});

describe("what Claude is told", () => {
  it("merges the target from where it was fetched, and leaves the push to you", async () => {
    const text = await told(pull({ conflicts: true }), "solve");
    expect(text).toContain('!7 "Keep the cart" (feature/cart → main) conflicts with main');
    expect(text).toContain("`refs/kladler/targets/7`");
    expect(text).toContain("Don't push");
  });

  it("has the merge name the branches, not the clone's ref, whatever they are called", async () => {
    const [source, target] = ["feature/it's-$(id)", 'release/"x"'];
    const dir = mkdtempSync(join(tmpdir(), "kd-solve-"));
    const sh = (command: string) =>
      execFileSync("sh", ["-c", command], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
    const commit = (text: string) => {
      writeFileSync(join(dir, "cart.ts"), text);
      git("add", ".");
      git("commit", "-m", "Change the cart");
    };
    git("init", "-b", source);
    git("config", "user.name", "Sam K");
    git("config", "user.email", "sam@example.com");
    commit("one\n");
    git("checkout", "--detach");
    commit("theirs\n");
    git("update-ref", "refs/kladler/targets/7", "HEAD");
    git("checkout", source);
    commit("mine\n");

    const text = await told(pull({ conflicts: true, source, target }), "solve");
    const [merge = "", finish = ""] = [...text.matchAll(/`(git [^`]+)`/g)].map((m) => m[1]);
    expect(() => sh(merge)).toThrow();
    writeFileSync(join(dir, "cart.ts"), "both\n");
    git("add", ".");
    sh(finish);
    expect(sh("git log -1 --format=%B")).toBe(`Merge branch '${target}' into ${source}`);
    expect(sh("git log -1 --format=%P").split(" ")).toHaveLength(2);
  });

  it("names the build that failed and where its log is, and asks before a change", async () => {
    const text = await told(failed, "cause");
    expect(text).toContain('The build "web-ci" failed');
    expect(text).toContain("https://dev.azure.com/contoso/Shop/_git/web/pullrequest/7");
    expect(text).toContain("before you change anything");
    expect(text).toContain("Don't push");
  });

  it("numbers a pull request as GitHub does, and keeps Claude from writing there", async () => {
    const text = await told(pull({ conflicts: true, host: "github", repositoryId: "501" }), "solve");
    expect(text).toContain('#7 "Keep the cart" (feature/cart → main) conflicts with main');
    expect(text).toContain("Don't push and don't write on GitHub");
  });

  it("quotes the reviewers' open threads, not settled ones or your own notes, and sends nothing", async () => {
    const text = await told(pull({ toWorkThrough: 1 }), "answers", [
      thread(1, "Anna L", "Why is the name read twice?"),
      thread(2, "Anna L", "Typo", { status: "fixed" }),
      thread(3, "Sam K", "Look here first", {
        comments: [{ id: 1, author: "Sam K", authorId: "me", text: "Look here first", published: "" }],
      }),
      // Another account with your display name is a reviewer like any other (#1860).
      thread(4, "Sam K", "Why not a map?", {
        comments: [{ id: 1, author: "Sam K", authorId: "other", text: "Why not a map?", published: "" }],
      }),
    ]);
    expect(text).toContain("Anna L on src/cart.ts, line 12:\n> Why is the name read twice?");
    expect(text).toContain("Why not a map?");
    expect(text).not.toContain("Typo");
    expect(text).not.toContain("Look here first");
    expect(text).toContain("don't write in Azure DevOps");
  });

  it("asks nothing when the comments were settled since the list was read", async () => {
    await expect(told(pull({ toWorkThrough: 1 }), "answers", [])).rejects.toThrow("waits for an answer any more");
  });
});
