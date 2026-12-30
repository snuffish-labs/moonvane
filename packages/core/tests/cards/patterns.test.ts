import { describe, expect, it } from "vitest";
import { type Asked, byPattern, widerOf } from "../../src/cards/kinds.js";
import { patternKind } from "../../src/cards/patterns.js";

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
