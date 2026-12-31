import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { type Asked, byPattern, widerOf } from "../../src/cards/kinds.js";
import { patternKind, ruleKinds } from "../../src/cards/patterns.js";

const bash = (command: string, more: Partial<Asked> = {}): Asked => ({
  ...{ tool: "Bash", input: { command }, cwd: "/repo", folder: "/repo" },
  ...more,
});
const wider = (command: string) => widerOf(bash(command)).map((kind) => kind.text);
const covers = (pattern: string, asked: Asked) => {
  const kind = patternKind(pattern);
  if (!kind) throw new Error(`${pattern} is no pattern`);
  return byPattern([kind], asked);
};

describe("the patterns a card offers", () => {
  it.each([
    ["gh api graphql -f query='mutation { a }'", ["gh api graphql *", "gh api *"]],
    ["gh api -X PATCH repos/o/r/pulls/1", ["gh api *"]],
    ["npm run build", ["npm run build *", "npm run *"]],
    ["cd /repo && gh pr merge 12 --auto 2>&1 | tail -5", ["gh pr merge *", "gh pr *"]],
    ["gh api graphql -f query=x | jq -r .data", ["gh api graphql *", "gh api *"]],
    ["dotnet test", ["dotnet test *"]],
  ])("%s", (command, texts) => expect(wider(command)).toEqual(texts));

  it.each([
    "rm -rf build",
    "rm dist",
    "/bin/mv dist old",
    "ssh prod uptime",
    "npm test && npm run build",
    "sudo apt install x",
    "bash deploy.sh",
    "python3 -c 'print(1)'",
    "$RUN it all",
    "TOKEN=x gh api graphql",
    "npm run build > out.txt",
    "for a in b; do",
    'echo "$(gh api x',
  ])("are none for %s", (command) => expect(wider(command)).toEqual([]));

  it("are none where something else than the command made Claude Code ask", () => {
    expect(widerOf(bash("npm run build", { odd: true }))).toEqual([]);
    expect(widerOf(bash("npm run build", { alone: true }))).toEqual([]);
    const input = { command: "npm run build", dangerouslyDisableSandbox: true };
    expect(widerOf(bash("npm run build", { input }))).toEqual([]);
    expect(widerOf(bash("npm run build", { tool: "PowerShell" }))).toEqual([]);
  });
});

describe("what a pattern covers", () => {
  it.each([
    ["gh api graphql *", "gh api graphql -f query='mutation { a }'"],
    ["gh api *", 'gh api -X DELETE "repos/$R"'],
    ["npm test", "npm test"],
    ["npm test *", "npm test"],
    ["npm run *", "npm run build && npm run lint 2>&1 | tail -3"],
    ["npm run *", "npm run build | grep -i error"],
    ["npm run *", "npm run build | grep -vE -A3 'a|b' | sort -rnk2 | uniq -c | head -5"],
    ["gh api *", "gh api repos/o/r | jq -r .name"],
  ])("%s covers %s", (pattern, command) => expect(covers(pattern, bash(command))).toBe(true));

  it.each([
    ["npm test", "npm test -- --watch"],
    ["gh api *", "gh pr merge 12"],
    ["gh api *", "gh apis x"],
    ["npm run *", "npm run build && rm -r build"],
    ["npm run *", "npm run build > ~/.bashrc"],
    ["npm run *", "npm run build $(rm -r build)"],
    ["npm run *", "npm run build < ~/.ssh/id_rsa"],
    ["npm run *", "npm run build | grep key ~/.ssh/id_rsa"],
    ["npm run *", "npm run build | grep -f ~/.ssh/id_rsa"],
    ["npm run *", "npm run build | grep -ea ~/.ssh/id_rsa"],
    ["npm run *", "npm run build | grep -r key"],
    ["npm run *", "npm run build | sort -o~/.bashrc"],
    ["npm run *", "npm run build | sort -T/tmp/x"],
    ["npm run *", "npm run build | uniq ~/.ssh/id_rsa"],
    ["npm run *", `npm run build | jq 'import "a" as $a; $a'`],
    ["npm run *", "PATH=/tmp npm run build"],
    ["npm run *", "npm $X build"],
    ["npm run *", "bash -c 'npm run build'"],
    ["npm run *", "npm run 'build"],
  ])("%s doesn't cover %s", (pattern, command) => expect(covers(pattern, bash(command))).toBe(false));

  it("isn't a call that a hook of yours or something odd made ask", () => {
    expect(covers("npm run *", bash("npm run build", { odd: true }))).toBe(false);
    expect(covers("npm run *", bash("npm run build", { alone: true }))).toBe(false);
  });
});

describe("a pattern you type", () => {
  it("is the same however it is spaced", () => {
    expect(patternKind("  gh  api graphql * ")).toEqual(patternKind("gh api graphql *"));
    expect(patternKind("gh api graphql *")?.text).toBe("gh api graphql *");
  });

  it.each([
    "",
    "*",
    "gh * merge",
    "gh api*",
    "npm test && ls",
    "sudo *",
    "/bin/bash *",
    "builtin *",
    "setsid npm *",
    "stdbuf *",
    "busybox *",
    "watch *",
    "trap *",
    "tcsh *",
    "pwsh *",
    "A=b npm test",
    'echo "x"',
  ])("is none: %s", (typed) => expect(patternKind(typed)).toBeNull());
});

describe("git in another folder", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "patterns-")));
  afterAll(() => rmSync(root, { recursive: true }));
  const [repo, tree, other] = ["repo", "tree", "other"].map((name) => join(root, name)) as [string, string, string];
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  for (const folder of [repo, other]) {
    git("init", "-q", folder);
    git("-C", folder, "-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "--allow-empty", "-m", "Start");
  }
  git("-C", repo, "worktree", "add", "-q", tree);
  const here = (command: string, more: Partial<Asked> = {}) => bash(command, { cwd: repo, folder: repo, ...more });
  const texts = (asked: Asked) => widerOf(asked).map((kind) => kind.text);

  it("is offered and covered as git here in a worktree of the same repository, and nowhere else", () => {
    expect(texts(here(`git -C ${tree} grep -n key`))).toEqual(["git grep *"]);
    expect(covers("git grep *", here(`git -C ${tree} grep -n key`))).toBe(true);
    expect(covers("git grep *", here(`git -C ../tree grep -n key && git -C ${tree} log -3`))).toBe(true);
    expect(covers("git grep *", here(`git -C ${other} grep -n key`))).toBe(false);
    expect(covers("git grep *", here(`git -C ${root} grep -n key`))).toBe(false);
    expect(covers("git grep *", here(`git -C "$X" grep -n key`))).toBe(false);
    expect(texts(here(`git -C ${other} grep -n key`))).toEqual([]);
  });

  it("is no reason to ask by its folder alone, whether Claude Code names the folder or nothing", () => {
    const named = { odd: true, path: `${tree}/HEAD` };
    const unsaid = { alone: true, path: null };
    const grep = `git -C ${tree} grep -n '/api/' HEAD -- src | head -5`;
    for (const why of [named, unsaid]) {
      expect(covers("git grep *", here(grep, why))).toBe(true);
      expect(texts(here(grep, why))).toEqual(["git grep *"]);
    }
    expect(covers("git grep *", here(grep, { odd: true }))).toBe(false);
    expect(covers("git grep *", here(grep, { odd: true, path: "/etc/passwd" }))).toBe(false);
    expect(covers("git grep *", here("git grep key", unsaid))).toBe(false);
  });

  it.each([
    "grep --no-index key /etc",
    "diff /etc/passwd /etc/group",
    "diff ../other/a.txt a.txt",
    "diff --output=/etc/x",
    "grep key > /tmp/x",
    "grep -nf /home/me/secret",
    'diff "$HOME/a" "$HOME/b"',
    "diff $FILES",
  ])("still asks for what leads out of the repository: git %s", (does) => {
    const asked = here(`git -C ${tree} ${does}`, { alone: true, path: null });
    expect(covers(`git ${does.split(" ")[0]} *`, asked)).toBe(false);
  });
});

describe("a rule in a skill's allowed-tools", () => {
  const lets = (rule: string, command: string) => byPattern(ruleKinds(rule), bash(command));

  it.each([
    ["Bash(git:*)", "git grep -n key"],
    ["Bash(git *)", "git blame a.ts | head -5"],
    ["Bash(git:*)", "git worktree add /tmp/review abc123"],
    ["Bash(git -C:*)", "git shortlog -sn"],
    ["Bash(git:*)", 'git show "HEAD:$F"'],
    ["Bash(git:*)", "git fetch origin main"],
    ["Bash(git:*)", "git ls-remote --heads origin main"],
    ["Bash(git --no-pager log:*)", "git --no-pager log -3"],
    ["Bash(npm run check:*)", "npm run check -- src"],
    ["Bash(git branch --show-current)", "git branch --show-current"],
    ["Bash(dotnet:*)", "dotnet build"],
  ])("%s lets it run %s", (rule, command) => expect(lets(rule, command)).toBe(true));

  it.each([
    ["Bash(git:*)", "git reset --hard"],
    ["Bash(git:*)", "git branch -D main"],
    ["Bash(git:*)", "git worktree remove /tmp/review"],
    ["Bash(git:*)", "git push"],
    ["Bash(git:*)", "git grep -Ovim key"],
    ["Bash(git:*)", "git grep --open-files-in-pager=vim key"],
    ["Bash(git:*)", "git diff --output=a.ts"],
    ["Bash(git:*)", 'git diff "$X"'],
    ["Bash(git:*)", "git fetch --upload-pack=x ."],
    ["Bash(git:*)", "git fetch origin main:main"],
    ["Bash(git:*)", "git ls-remote --exec=x origin"],
    ["Bash(git:*)", "git ls-remote --upload-pack=x origin"],
    ["Bash(git:*)", "git ls-remote https://example.com/x.git"],
    ["Bash(git --no-pager log:*)", "git blame a.ts"],
    ["Bash(rm:*)", "rm a.txt"],
    ["Bash(rm -rf:*)", "rm -rf build"],
    ["Bash", "npm test"],
    ["Bash(*)", "npm test"],
    ["Bash(bash:*)", "bash deploy.sh"],
    ["Read", "npm test"],
  ])("%s doesn't let it run %s", (rule, command) => expect(lets(rule, command)).toBe(false));
});
