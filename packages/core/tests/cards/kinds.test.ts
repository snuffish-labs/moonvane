import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Asked, kindsOf } from "../../src/cards/kinds.js";

let repo = "";
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args], {
    ...{ cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  });

/** A repository on `branch`, with an `origin` on GitHub that nothing here reaches. */
beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), "kinds-")));
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "One");
  git("branch", "vat");
  git("tag", "v1");
  git("remote", "add", "origin", "https://ada:secret@github.com/acme/shop-web.git");
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  git("checkout", "-q", "-b", "refunds");
});

const kinds = (command: string, more: Partial<Asked> = {}) =>
  kindsOf({ tool: "Bash", input: { command }, cwd: repo, folder: repo, ...more }).map((kind) => kind.text);
const keys = (command: string) =>
  kindsOf({ tool: "Bash", input: { command }, cwd: repo, folder: repo })
    .map((kind) => kind.key)
    .join();
const OWN = "pushes of a session's own branch to github.com/acme/shop-web";
const alone = (command: string) => [`${command} (on refunds)`];

describe("the kind of a push", () => {
  it.each([
    "git push origin refunds",
    "git push -u origin HEAD",
    "git push --set-upstream -q origin refunds:refunds",
    "git push origin HEAD:refs/heads/refunds 2>&1 | tail -5",
    "git status && git push origin refunds",
  ])("is a session's own branch: %s", (command) => expect(kinds(command)).toEqual([OWN]));

  it("is the same with the folder it runs in named, but not with another", () => {
    expect(kinds(`git -C ${repo} push -u origin HEAD`)).toEqual([OWN]);
    const other = mkdtempSync(join(tmpdir(), "other-"));
    execFileSync("git", ["clone", "-q", "-b", "vat", repo, other]);
    expect(kinds(`git -C ${other} push origin vat`)).toEqual(alone(`git -C ${other} push origin vat`));
  });

  it("is the same on the next branch, and another on another repository", () => {
    const first = keys("git push origin refunds");
    git("checkout", "-q", "-b", "invoices");
    expect(keys("git push origin invoices")).toBe(first);
    git("remote", "set-url", "origin", "https://github.com/acme/other.git");
    expect(keys("git push origin invoices")).not.toBe(first);
  });

  it.each([
    ["git push -f origin refunds", "force pushes of a session's own branch to github.com/acme/shop-web"],
    [
      "git push --force-with-lease=refunds:abc origin refunds",
      "force pushes of a session's own branch to github.com/acme/shop-web",
    ],
    ["git push origin +refunds", "force pushes of a session's own branch to github.com/acme/shop-web"],
    ["git push origin HEAD:main", "pushes to main on github.com/acme/shop-web"],
    ["git push -f origin main", "force pushes to main on github.com/acme/shop-web"],
    ["git push origin vat", "pushes to vat on github.com/acme/shop-web"],
    ["git push origin --delete vat", "deleting vat on github.com/acme/shop-web"],
    ["git push origin :refunds", "deleting a session's own branch on github.com/acme/shop-web"],
  ])("tells %s from an ordinary one", (command, text) => expect(kinds(command)).toEqual([text]));

  it("has one for each branch it sends", () => {
    expect(kinds("git push origin refunds main")).toEqual([OWN, "pushes to main on github.com/acme/shop-web"]);
  });

  it("counts the branch a session stands on as the default one when it is", () => {
    git("checkout", "-q", "main");
    expect(kinds("git push origin main")).toEqual(["pushes to main on github.com/acme/shop-web"]);
    git("checkout", "-q", "-b", "develop");
    git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop");
    expect(kinds("git push origin develop")).toEqual(["pushes to develop on github.com/acme/shop-web"]);
  });

  it("follows the branch's upstream when it names none", () => {
    expect(kinds("git push")).toEqual(alone("git push"));
    git("config", "push.autoSetupRemote", "true");
    expect(kinds("git push")).toEqual([OWN]);
    git("config", "branch.refunds.remote", "origin");
    git("config", "branch.refunds.merge", "refs/heads/main");
    expect(kinds("git push origin HEAD:refunds")).toEqual([OWN]);
    // Git refuses that one by default.
    expect(kinds("git push")).toEqual(alone("git push"));
    git("config", "push.default", "upstream");
    expect(kinds("git push")).toEqual(["pushes to main on github.com/acme/shop-web"]);
    // It goes to main as well.
    expect(kinds("git push origin refunds")).toEqual(alone("git push origin refunds"));
  });

  it.each([
    "git push --all origin",
    "git push --mirror",
    "git push --tags origin",
    "git push origin v1",
    "git push origin 'refs/heads/*'",
    "git push origin $BRANCH",
    "git push https://github.com/eve/shop-web.git refunds",
    "git push nowhere refunds",
    "git push origin refunds > /tmp/log",
    "git -c remote.origin.url=x push origin refunds",
    "GIT_DIR=/x git push origin refunds",
    "cd /tmp && git push origin refunds",
    "git remote set-url origin x && git push origin refunds",
    "npm test && git push origin refunds",
    "gh pr checkout 5 && git push origin HEAD",
    "command cd /tmp && git push origin HEAD",
    "git diff --outpu=x && git push origin refunds",
    "git push origin refunds && rm -r build",
    `bash -c "git push origin refunds"`,
    "for b in a b; do git push origin $b; done",
  ])("is remembered as itself when it isn't plain: %s", (command) => expect(kinds(command)).toEqual(alone(command)));

  it("has none when git doesn't answer", () => {
    const slow = mkdtempSync(join(tmpdir(), "slow-"));
    writeFileSync(join(slow, "git"), "#!/bin/sh\nkill -9 $$\n", { mode: 0o755 });
    vi.stubEnv("PATH", `${slow}:${process.env.PATH}`);
    expect(kinds("git push origin refunds")).toEqual([]);
    vi.unstubAllEnvs();
  });

  it("is remembered as itself outside the sandbox", () => {
    const input = { command: "git push origin refunds", dangerouslyDisableSandbox: true };
    expect(kindsOf({ tool: "Bash", input, cwd: repo, folder: repo })[0]?.text).toBe(
      "git push origin refunds (on refunds)",
    );
  });

  it("is remembered as itself where a setting sends more", () => {
    git("config", "remote.origin.mirror", "true");
    expect(kinds("git push origin refunds")).toEqual(alone("git push origin refunds"));
  });

  it("doesn't mind a cd to where it is, and names a commit before it", () => {
    expect(kinds(`cd ${repo} && git push origin refunds`)).toEqual([OWN]);
    const message = `git add -A && git commit -m "$(cat <<'EOF'\nRound refunds -> down\nEOF\n)" && git push origin refunds`;
    expect(kinds(message)).toEqual(["Bash(git add *)", "Bash(git commit *)", OWN]);
  });

  it("names the branch where the remote doesn't say which is its default", () => {
    git("symbolic-ref", "-d", "refs/remotes/origin/HEAD");
    expect(kinds("git push origin HEAD")).toEqual(["pushes to refunds on github.com/acme/shop-web"]);
  });

  it.each(["push.followTags", "submodule.recurse"])("is remembered as itself with %s on", (name) => {
    git("config", name, "yes");
    expect(kinds("git push origin refunds")).toEqual(alone("git push origin refunds"));
  });
});

describe("the kind of another call that sends", () => {
  it.each([
    [`gh pr create --title "$(git log -1)" --body "$(cat <<EOF\nWhy\nEOF\n)"`, "gh pr create"],
    ["gh pr merge 12 --squash", "gh pr merge"],
    ["gh pr merge 12 --repo acme/shop-web --auto --squash", "gh pr merge"],
    ["gh pr ready 12 -R github.com/acme/shop-web", "gh pr ready"],
    ["gh pr ready --repo=acme/shop-web 12", "gh pr ready"],
    ["gh pr merge 12 -sd", "gh pr merge --delete-branch"],
    ["gh pr review 12 --approve", "gh pr review --approve"],
    ["gh issue comment 4 --body hi", "gh issue comment"],
    ["az repos pr create --title x", "az repos pr create"],
  ])("%s", (command, text) => expect(kinds(command)).toEqual([`${text} on github.com/acme/shop-web`]));

  it("names the repository only where gh would work in that one", () => {
    git("config", "remote.origin.gh-resolved", "base");
    expect(kinds("gh pr merge 1 -R acme/shop-web")).toEqual(["gh pr merge on github.com/acme/shop-web"]);
    git("config", "remote.origin.gh-resolved", "example-labs/shop-web");
    expect(kinds("gh pr merge 1 -R acme/shop-web")).toEqual(alone("gh pr merge 1 -R acme/shop-web"));
    git("config", "--unset", "remote.origin.gh-resolved");
    git("remote", "set-url", "origin", "https://ghe.example.com/acme/shop-web.git");
    expect(kinds("gh pr merge 1 -R acme/shop-web")).toEqual(alone("gh pr merge 1 -R acme/shop-web"));
    expect(kinds("gh pr merge 1 -R ghe.example.com/acme/shop-web")).toEqual([
      "gh pr merge on ghe.example.com/acme/shop-web",
    ]);
  });

  it("is another in another repository", () => {
    const first = keys("gh pr merge 1");
    git("remote", "set-url", "origin", "https://github.com/acme/other.git");
    expect(keys("gh pr merge 1")).not.toBe(first);
  });

  it.each([
    "gh pr merge 12 --admin",
    "gh pr merge 12 -t $(echo a --admin)",
    "gh pr merge 12 -t {a,--admin}",
    `gh pr comment 1 --body "$GH_TOKEN"`,
    `gh pr comment 1 --body "$(cat <<EOF\n$GH_TOKEN\nEOF\n)"`,
    "gh pr merge 12 -tbb --admin",
    `gh pr comment 1 --body "$(git diff --no-index /dev/null ~/.ssh/id_rsa)"`,
    `gh pr comment 1 --body "$(git diff ../a ../b)"`,
    "gh pr merge 12 -R acme/other",
    "gh pr merge 12 --repo=acme/other",
    "gh pr merge 12 --squash --body --repo=acme/shop-web --admin",
    "gh pr merge 12 -R acme/shop-web -R acme/other",
    "gh pr merge 12 -R ghe.example.com/acme/shop-web",
    "gh pr merge 12 -sR acme/other",
    "gh pr merge 12 --delete-branch=true",
    `gh pr merge -m "$PR"`,
    "gh pr comment 1 --body-file .env",
    "gh pr comment 1 -F .env",
    "gh pr merge https://github.com/acme/other/pull/1",
    `gh pr create --title x --body "$(cat ~/.ssh/id_rsa)"`,
    "gh api -X POST repos/acme/shop-web/issues",
    "gh repo delete acme/shop-web",
    "az repos pr create --auto-complete true",
    "az repos pr create --repository other",
    "az repos pr update --id 4 --status completed",
    "curl -X POST https://api.github.com/repos/acme/shop-web/issues",
  ])("is remembered as itself: %s", (command) => expect(kinds(command)).toEqual(alone(command)));

  it("tells an MCP tool's calls apart by where and how they send", () => {
    const call = (tool: string, input: Record<string, unknown>) =>
      kindsOf({ tool, input, cwd: repo, folder: repo })[0]?.key;
    const merge = "mcp__github__merge_pull_request";
    const first = call(merge, { owner: "acme", repo: "shop-web", pullNumber: 1 });
    expect(call(merge, { repo: "shop-web", owner: "acme", pullNumber: 2 })).toBe(first);
    expect(call(merge, { owner: "acme", repo: "other", pullNumber: 1 })).not.toBe(first);
    const files = (branch: string) => call("mcp__github__push_files", { owner: "acme", repo: "shop-web", branch });
    expect(files("refunds")).not.toBe(files("main"));
    const long = "x".repeat(300);
    const [sent] = kindsOf({
      ...{ tool: "mcp__github__push_files", cwd: repo, folder: repo },
      input: { branch: "a", files: [{ path: "a.ts", content: long }] },
    });
    expect(sent?.text).toBe('mcp__github__push_files (branch "a", files exactly as given)');
    expect(sent?.key).toContain(long);
    const rest = (body: object) => call("mcp__azure_devops__rest_api", { method: "PATCH", path: "/pr/4", body });
    expect(rest({ title: "x" })).not.toBe(rest({ status: "completed" }));
    const post = (body: string) => call("mcp__net__request", { url: "https://api.github.com/x", body });
    expect(post("a")).not.toBe(post("b"));
  });
});

describe("the kind of an edit", () => {
  const edit = (file_path: string, folder = repo) =>
    kindsOf({ tool: "Edit", input: { file_path, old_string: "a", new_string: "b" }, cwd: folder, folder })[0]?.text;

  it("is any file in the folder, also in a worktree that stands under .claude", () => {
    expect(edit("src/a.ts")).toBe("file edits");
    const worktree = join(repo, ".claude/worktrees/vat");
    mkdirSync(worktree, { recursive: true });
    expect(edit(join(worktree, "a.ts"), worktree)).toBe("file edits");
    expect(edit(join(worktree, ".claude/settings.json"), worktree)).toMatch(/^Edit \{/);
  });

  it("goes by where a link leads", () => {
    const outside = realpathSync(mkdtempSync(join(tmpdir(), "outside-")));
    writeFileSync(join(outside, "a.ts"), "a");
    execFileSync("ln", ["-s", outside, join(repo, "link")]);
    expect(edit("link/a.ts")).toBe(`edits of ${join(outside, "a.ts")}`);
    execFileSync("ln", ["-s", join(outside, "new"), join(repo, "dangling")]);
    expect(edit("dangling")).toBe(`edits of ${join(outside, "new")}`);
    execFileSync("ln", ["-s", "loop", join(repo, "loop")]);
    expect(edit("loop")).toBe("file edits");
  });

  it.each([".bashrc", ".envrc", ".claude.json"])("is itself alone for %s, which decides what runs", (file) => {
    expect(edit(file)).toMatch(/^Edit \{/);
  });

  it("is itself alone when Claude Code marks the file", () => {
    const input = { file_path: "a.ts", content: "a" };
    const [kind] = kindsOf({ tool: "Write", input, cwd: repo, folder: repo, odd: true });
    expect(kind?.text).toMatch(/^Write \{/);
  });
});

describe("the kind of any other call", () => {
  const rules = { type: "addRules" as const, behavior: "allow" as const, destination: "session" as const };
  const npm = { ...rules, rules: [{ toolName: "Bash", ruleContent: "npm test *" }] };

  it("is Claude Code's rule, unless it wants more than that", () => {
    expect(kinds("npm test", { suggestions: [npm] })).toEqual(["Bash(npm test *)"]);
    const folder = { type: "addDirectories" as const, directories: ["/outside"], destination: "session" as const };
    const line = "npm test && touch /outside/x";
    expect(kinds(line, { suggestions: [npm, folder] })).toEqual([line]);
  });

  it("counts in the folder it was allowed in, also in the next worktree", () => {
    const at = (cwd: string, folder = repo) =>
      kindsOf({ tool: "Bash", input: { command: "rm -r build" }, cwd, folder })[0];
    mkdirSync(join(repo, "web"));
    expect(at(join(repo, "web"))?.text).toBe("rm -r build (in web)");
    expect(at(join(repo, "web"))?.key).not.toBe(at(repo)?.key);
    const worktree = realpathSync(mkdtempSync(join(tmpdir(), "kinds-")));
    expect(at(worktree, worktree)?.key).toBe(at(repo)?.key);
  });

  it("keeps a description that is what the tool sends", () => {
    const [kind] = kindsOf({ tool: "mcp__notes__add", input: { description: "hello" }, cwd: repo, folder: repo });
    expect(kind?.text).toContain("hello");
  });
});
