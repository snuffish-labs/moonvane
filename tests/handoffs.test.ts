import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { answerOf, editHandoff, handoffChecks, handoffReplyOf, saveHandoff } from "../src/handoffs.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  }).trim();

function repo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "kladler-handoff-"));
  git(cwd, "init", "-q", "-b", "checkout/payments");
  writeFileSync(join(cwd, "a.txt"), "a\n");
  git(cwd, "add", "--all");
  git(cwd, "commit", "-q", "-m", "start");
  return cwd;
}

const usage = (n: number) => ({ input_tokens: n, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 });
/** Claude Code's transcript: the session's answers, and a subagent's after them. */
const transcript = [
  { type: "user", message: { content: "Go" } },
  { type: "assistant", message: { usage: { ...usage(1000), cache_read_input_tokens: 600_000, output_tokens: 500 } } },
  { type: "assistant", isSidechain: true, message: { usage: usage(9) } },
]
  .map((r) => JSON.stringify(r))
  .join("\n");

const outline = {
  goal: "Rewrite checkout.",
  done: "The payment service.",
  decisions: [],
  didntWork: [],
  next: ["Checkout UI"],
  readFirst: ["src/payments/gateway.ts"],
  questions: [],
};

describe("handoffChecks", () => {
  it("reads the branch, the last commit and the session's context from a real repository", async () => {
    const cwd = repo();
    expect(await handoffChecks(cwd, transcript)).toEqual({
      branch: "checkout/payments",
      commit: git(cwd, "rev-parse", "--short", "HEAD"),
      uncommitted: 0,
      tokens: 601_500,
    });
  });

  it("counts a dirty tree as uncommitted, and says none for a detached head or no answer yet", async () => {
    const cwd = repo();
    git(cwd, "checkout", "-q", "--detach");
    writeFileSync(join(cwd, "a.txt"), "changed\n");
    writeFileSync(join(cwd, "new.txt"), "new\n");
    expect(await handoffChecks(cwd, "")).toMatchObject({ branch: null, uncommitted: 2, tokens: null });
  });
});

describe("saveHandoff", () => {
  const checks = { branch: "main", commit: "a41c9e2", uncommitted: 0, tokens: 1000 };

  it("saves each handoff after the last in the repository's docs/handoffs, and reads it back", async () => {
    const cwd = repo();
    const first = await saveHandoff(cwd, "Checkout rewrite", outline, checks);
    expect(first).toEqual({
      title: "Checkout rewrite",
      from: 1,
      to: 2,
      outline,
      checks,
      file: join(cwd, "docs", "handoffs", "checkout-rewrite", "1-to-2.md"),
    });
    const second = await saveHandoff(join(cwd, "docs"), "Checkout rewrite", outline, checks);
    expect(second.file).toBe(join(cwd, "docs", "handoffs", "checkout-rewrite", "2-to-3.md"));
  });

  it("keeps git from seeing the handoffs with one line in .git/info/exclude, added once", async () => {
    const cwd = repo();
    await saveHandoff(cwd, "Checkout rewrite", outline, checks);
    await saveHandoff(cwd, "Fix sheet height", outline, checks);
    const exclude = readFileSync(join(cwd, ".git", "info", "exclude"), "utf8");
    expect(exclude.split("\n").filter((l) => l === "/docs/handoffs/")).toHaveLength(1);
    expect(git(cwd, "status", "--porcelain")).toBe("");
    expect(existsSync(join(cwd, ".gitignore"))).toBe(false);
  });

  it("refuses a folder outside git, where there is nowhere to keep it", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "kladler-no-git-"));
    await expect(saveHandoff(cwd, "Loose", outline, checks)).rejects.toThrow("kept in a git repository");
  });
});

describe("editHandoff", () => {
  it("saves the edited outline over the file and keeps its title, phases and Klådler's checks", async () => {
    const checks = { branch: "main", commit: "a41c9e2", uncommitted: 2, tokens: 612_000 };
    const saved = await saveHandoff(repo(), "Checkout rewrite", outline, checks);
    const edited = { ...outline, next: ["Cart summary", "Payment step"], questions: ["Apple Pay in phase 3?"] };
    const back = await editHandoff(saved.file, edited);
    expect(back).toEqual({ ...saved, outline: edited });
    expect(readFileSync(saved.file, "utf8")).toContain("- Cart summary\n- Payment step");
  });
});

describe("handoffReplyOf", () => {
  it("hands on the outline, and throws the fork's own error", () => {
    expect(handoffReplyOf({ type: "written", outline })).toEqual(outline);
    expect(() => handoffReplyOf({ type: "failed", error: "Claude's handoff stopped: error_max_turns" })).toThrow(
      "error_max_turns",
    );
    expect(() => handoffReplyOf({ type: "written" })).toThrow("without its outline");
  });
});

describe("answerOf", () => {
  it("hands on the earlier phase's answer, and throws the fork's own error", () => {
    expect(answerOf({ type: "answered", answer: "Only network is retried." })).toBe("Only network is retried.");
    expect(() => answerOf({ type: "failed", error: "The earlier phase answered with nothing" })).toThrow(
      "answered with nothing",
    );
    expect(() => answerOf({ type: "written", outline })).toThrow("didn't answer");
  });
});
