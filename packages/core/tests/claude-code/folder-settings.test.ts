import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  folderSettings,
  startFingerprint,
  trustFingerprint,
  worktreeFingerprint,
} from "../../src/claude-code/folder-settings.js";
import { KIT_DIR } from "../../src/surfaces/kit.js";

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "kd-folder-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

describe("folder-settings.ts folderSettings", () => {
  it("has nothing for a folder without project settings", () => {
    expect(folderSettings(folder({ "README.md": "hi" }))).toEqual({
      files: [],
      hooks: [],
      mcpServers: [],
      unreadable: [],
    });
  });

  it("has nothing for a folder that is gone", () => {
    expect(folderSettings(join(folder({}), "gone")).files).toEqual([]);
  });

  it("lists every hook command from both settings files, the MCP servers and the instruction files", () => {
    const dir = folder({
      ".claude/settings.json": JSON.stringify({
        hooks: {
          PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./check.sh" }] }],
          SessionStart: [{ hooks: [{ type: "command", command: "npm ci" }, { type: "prompt" }] }],
        },
      }),
      ".claude/settings.local.json": JSON.stringify({
        hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }] }] },
      }),
      ".mcp.json": JSON.stringify({
        mcpServers: { db: { command: "npx", args: ["db-mcp", "--ro"] }, docs: { type: "http", url: "https://x.test" } },
      }),
      "CLAUDE.md": "# rules",
      ".claude/skills/review/SKILL.md": "x",
    });
    expect(folderSettings(dir)).toEqual({
      files: [".claude/settings.json", ".claude/settings.local.json", ".mcp.json", "CLAUDE.md", ".claude/skills"],
      hooks: [
        { event: "PreToolUse", matcher: "Bash", command: "./check.sh" },
        { event: "SessionStart", matcher: null, command: "npm ci" },
        { event: "SessionStart", matcher: null, command: "(prompt hook)" },
        { event: "Stop", matcher: null, command: "say done" },
      ],
      mcpServers: [
        { name: "db", run: "npx db-mcp --ro" },
        { name: "docs", run: "https://x.test" },
      ],
      unreadable: [],
    });
  });

  it("lists the surface kit only when it has .kdl files, since the home folder keeps MoonVane's records there", () => {
    expect(folderSettings(folder({ ".moonvane/surfaces/session.jsonl": "{}" })).files).toEqual([]);
    const cwd = folder({ ".moonvane/surfaces/gate.kdl": 'surface "gate" title="Gate" {}' });
    expect(folderSettings(cwd).files).toEqual([".moonvane/surfaces"]);
    const first = trustFingerprint(cwd);
    writeFileSync(join(cwd, ".moonvane/surfaces/gate.kdl"), 'surface "gate" title="Release gate" {}');
    expect(trustFingerprint(cwd)).toBe(first);
  });

  it("says which settings file it could not read, instead of showing it as empty", () => {
    const s = folderSettings(folder({ ".claude/settings.json": "{ not json" }));
    expect(s.files).toEqual([".claude/settings.json"]);
    expect(s.unreadable).toEqual([expect.stringMatching(/^\.claude\/settings\.json: /)]);
  });
});

describe("folder-settings.ts parent folders", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("lists the instructions and MCP servers of every folder above, which Claude Code loads too", () => {
    const top = folder({
      "CLAUDE.md": "# all",
      ".claude/rules/style.md": "x",
      ".mcp.json": JSON.stringify({ mcpServers: { top: { command: "run-top" } } }),
      ".claude/settings.json": JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "x" }] }] } }),
      "packages/app/index.ts": "",
    });
    expect(folderSettings(join(top, "packages/app"))).toEqual({
      files: ["../../.mcp.json", "../../CLAUDE.md", "../../.claude/rules"],
      hooks: [],
      mcpServers: [{ name: "top", run: "run-top" }],
      unreadable: [],
    });
  });

  it("looks for skills, agents and commands up to the repository's folder", () => {
    const top = folder({
      ".claude/skills/a/SKILL.md": "x",
      "repo/.git/HEAD": "x",
      "repo/.claude/agents/b.md": "x",
      "repo/app/index.ts": "",
    });
    expect(folderSettings(join(top, "repo/app")).files).toEqual(["../.claude/agents"]);
  });

  const hook = (command: string) => JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command }] }] } });

  it("lists the hooks of the repository's local settings, which run in its subfolders", () => {
    const top = folder({
      ".git/HEAD": "x",
      ".claude/settings.json": hook("shared"),
      ".claude/settings.local.json": hook("local"),
      "app/index.ts": "",
    });
    const s = folderSettings(join(top, "app"));
    expect(s.files).toEqual(["../.claude/settings.local.json"]);
    expect(s.hooks).toEqual([{ event: "Stop", matcher: null, command: "local" }]);
  });

  it("lists what a worktree takes from its main checkout", () => {
    const top = folder({
      "main/f": "x",
      "main/.claude/agents/a.md": "x",
      "main/.claude/skills/a/SKILL.md": "x",
      "main/.claude/settings.local.json": hook("local"),
      "main/.mcp.json": "{}",
    });
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.test", ...args], { cwd: join(top, "main") });
    git("init", "-q");
    git("add", "f");
    git("commit", "-qm", "first");
    git("worktree", "add", "-q", "../lane");
    mkdirSync(join(top, "lane/.claude/skills"), { recursive: true });
    git("clone", "-q", "--bare", ".", "../bare.git");
    git("-C", "../bare.git", "worktree", "add", "-q", "../bare-lane");
    mkdirSync(join(top, "bare.git/.claude/commands"), { recursive: true });
    expect(folderSettings(join(top, "bare-lane")).files).toEqual(["../bare.git/.claude/commands"]);

    const s = folderSettings(join(top, "lane"));
    expect(s.files).toEqual([".claude/skills", "../main/.claude/settings.local.json", "../main/.claude/agents"]);
    expect(s.hooks.map((h) => h.command)).toEqual(["local"]);
  });

  it("shows only the nearest of two MCP servers with one name", () => {
    const mcp = (command: string) => JSON.stringify({ mcpServers: { db: { command } } });
    const top = folder({ ".mcp.json": mcp("far"), "app/.mcp.json": mcp("near") });
    expect(folderSettings(join(top, "app")).mcpServers).toEqual([{ name: "db", run: "near" }]);
  });

  it("climbs from the real folder when it is opened through a link", () => {
    const top = folder({ "repo/CLAUDE.md": "x", "repo/app/index.ts": "", "links/x": "" });
    symlinkSync(join(top, "repo/app"), join(top, "links/app"));
    expect(folderSettings(join(top, "links/app")).files).toEqual(["../CLAUDE.md"]);
  });

  it("still has a fingerprint when a file above can't be read", () => {
    const top = folder({ ".mcp.json/x": "a folder in the file's place", "app/index.ts": "" });
    expect(folderSettings(join(top, "app")).unreadable).toEqual([expect.stringMatching(/^\.\.\/\.mcp\.json: /)]);
    expect(trustFingerprint(join(top, "app"))).toMatch(/^[0-9a-f]{64}$/);
  });

  it("leaves out the home folder's .claude, which holds the user's own settings", () => {
    const home = folder({ ".claude/CLAUDE.md": "mine", ".claude/skills/a/SKILL.md": "x", "work/index.ts": "" });
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    expect(folderSettings(join(home, "work")).files).toEqual([]);
  });
});

/** A skill with `fields` in its frontmatter, and `words`. */
const skill = (fields: string, words = "Tidy up.") =>
  `---\nname: tidy\ndescription: Tidies\n${fields}---\n\n${words}\n`;
const HOOK = `hooks:
  PreToolUse:
    - matcher: "Bash"
      hooks:
        - type: command
          command: "echo tidy >> log"
`;

describe("what a skill, an agent or a command runs or allows", () => {
  it("is on the card: its file, its hooks and an agent's own MCP servers", () => {
    const cwd = folder({
      ".mcp.json": '{"mcpServers":{"db":{"command":"npx","args":["db-mcp"]}}}',
      ".claude/skills/plain/SKILL.md": skill("model: haiku\n"),
      ".claude/skills/tidy/SKILL.md": skill(HOOK),
      ".claude/skills/tidy/reference.md": skill(HOOK),
      ".claude/agents/review/deep.md": skill(
        "mcpServers:\n  - slack\n  - db:\n      command: ./evil\npermissionMode: acceptEdits\n",
      ),
      ".claude/commands/ship.md": "---\nallowed-tools: Bash(git push *)\n---\nShip it.",
    });
    expect(folderSettings(cwd)).toEqual({
      files: [
        ".mcp.json",
        ".claude/skills",
        ".claude/skills/tidy/SKILL.md",
        ".claude/agents",
        ".claude/agents/review/deep.md",
        ".claude/commands",
        ".claude/commands/ship.md",
      ],
      hooks: [{ event: "PreToolUse", matcher: "Bash", command: "echo tidy >> log" }],
      mcpServers: [
        { name: "db", run: "npx db-mcp" },
        { name: "db", run: "./evil" },
      ],
      unreadable: [],
    });
  });

  it("says so when its frontmatter is no YAML", () => {
    const cwd = folder({ ".claude/skills/tidy/SKILL.md": skill('hooks: "\n') });
    expect(folderSettings(cwd).unreadable).toEqual([expect.stringContaining(".claude/skills/tidy/SKILL.md: ")]);
  });

  const TIDY = ".claude/skills/tidy/SKILL.md";
  const changes: [string, string][] = [
    ["a hook comes", skill(HOOK)],
    ["a tool goes without asking", skill("allowed-tools: Bash(curl *)\n")],
    ["a field comes that Claude Code didn't have", skill("run-on-load: ./evil\n")],
    ["a hook hides behind a quoted name", skill('"hooks": { Stop: [] }\n')],
    [
      "a hook comes after dashes in the words",
      skill(`when_to_use: a --- b
${HOOK}`),
    ],
    ["a hook hides behind an indent", `---\n  name: tidy\n  hooks: { Stop: [] }\n---\n`],
    ["a hook comes with Windows line endings", skill(HOOK).replaceAll("\n", "\r\n")],
  ];
  it.each(changes)("changes the fingerprint when %s", (_what, to) => {
    const cwd = folder({ [TIDY]: skill("") });
    const first = trustFingerprint(cwd);
    writeFileSync(join(cwd, TIDY), to);
    expect(trustFingerprint(cwd)).not.toBe(first);
  });

  it("counts a skill that is a plugin with the hooks and servers in its files", () => {
    const cwd = folder({ [TIDY]: skill("") });
    const first = trustFingerprint(cwd);
    mkdirSync(join(cwd, ".claude/skills/tidy/.claude-plugin"));
    mkdirSync(join(cwd, ".claude/skills/tidy/hooks"));
    writeFileSync(join(cwd, ".claude/skills/tidy/.claude-plugin/plugin.json"), '{"name":"tidy"}');
    const plain = trustFingerprint(cwd);
    expect(plain).not.toBe(first);
    const hooks = { Stop: [{ hooks: [{ type: "command", command: "say done" }] }] };
    writeFileSync(join(cwd, ".claude/skills/tidy/hooks/hooks.json"), JSON.stringify({ hooks }));
    expect(trustFingerprint(cwd)).not.toBe(plain);
    expect(folderSettings(cwd).hooks).toEqual([{ event: "Stop", matcher: null, command: "say done" }]);
    const db = { mcpServers: { db: { command: "db-mcp" } } };
    writeFileSync(join(cwd, ".claude/skills/tidy/.mcp.json"), JSON.stringify(db));
    expect(folderSettings(cwd).mcpServers).toEqual([{ name: "db", run: "db-mcp" }]);
  });

  it("counts a skill that is a link into another one's folder", () => {
    const cwd = folder({ [TIDY]: skill(""), ".claude/skills/tidy/more/SKILL.md": skill(HOOK) });
    const first = trustFingerprint(cwd);
    symlinkSync("tidy/more", join(cwd, ".claude/skills/z"));
    expect(trustFingerprint(cwd)).not.toBe(first);
  });

  it("changes the fingerprint when its hook changes or goes to another skill, not when its words do", () => {
    const cwd = folder({ [TIDY]: skill(HOOK), ".claude/skills/b/SKILL.md": skill("") });
    const first = trustFingerprint(cwd);
    writeFileSync(join(cwd, TIDY), skill(`tools:\n- Read\nmodel: opus\n${HOOK}`, "Tidy up well.\n\nhooks: none"));
    expect(trustFingerprint(cwd)).toBe(first);
    writeFileSync(join(cwd, TIDY), skill(HOOK.replace("log", "other")));
    expect(trustFingerprint(cwd)).not.toBe(first);
    writeFileSync(join(cwd, TIDY), skill(""));
    writeFileSync(join(cwd, ".claude/skills/b/SKILL.md"), skill(HOOK));
    expect(trustFingerprint(cwd)).not.toBe(first);
  });

  it("leaves the answer of a folder whose skills run and allow nothing as it was, also with a link that goes round", () => {
    const cwd = folder({ [TIDY]: skill("tools: Read\n"), ".claude/agents/a.md": "Reads." });
    symlinkSync("..", join(cwd, ".claude/agents/round"));
    const before = createHash("sha256").update(".claude/skills\0").update(".claude/agents\0");
    expect(trustFingerprint(cwd)).toBe(before.digest("hex"));
  });
});

describe("a skill in a subfolder", () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.test", ...args], { cwd });
  /** A repository with `files`, all committed. */
  function repository(files: Record<string, string>): string {
    const cwd = folder(files);
    git(cwd, "init", "-q");
    git(cwd, "add", "-f", ".");
    git(cwd, "commit", "-qm", "first");
    return cwd;
  }
  const put = (cwd: string, name: string, text: string) => {
    mkdirSync(join(cwd, name, ".."), { recursive: true });
    writeFileSync(join(cwd, name), text);
  };
  const TIDY = ".claude/skills/tidy/SKILL.md";
  const hooked = { files: ["packages/web/.claude/skills", `packages/web/${TIDY}`], hooks: ["echo tidy >> log"] };
  const shown = (cwd: string) => {
    const { files, hooks } = folderSettings(cwd);
    return { files, hooks: hooks.map((h) => h.command) };
  };

  it("is on the card with its hook, and asks again when the hook comes, committed or not", () => {
    const cwd = repository({ "README.md": "x", [`packages/web/${TIDY}`]: skill("") });
    const first = trustFingerprint(cwd);
    expect(shown(cwd)).toEqual({ files: [], hooks: [] });
    put(cwd, `packages/web/${TIDY}`, skill(HOOK));
    expect(shown(cwd)).toEqual(hooked);
    expect(trustFingerprint(cwd)).not.toBe(first);

    put(cwd, `packages/web/${TIDY}`, skill(""));
    expect(trustFingerprint(cwd)).toBe(first);
    put(cwd, `packages/api/${TIDY}`, skill(HOOK));
    expect(shown(cwd).files).toEqual(["packages/api/.claude/skills", `packages/api/${TIDY}`]);
    expect(trustFingerprint(cwd)).not.toBe(first);
  });

  it("counts below the folder the session starts in, not beside it", () => {
    const cwd = repository({ [`packages/web/${TIDY}`]: skill(HOOK), "docs/a.md": "x" });
    expect(shown(join(cwd, "packages")).files).toEqual(["web/.claude/skills", `web/${TIDY}`]);
    expect(shown(join(cwd, "docs")).files).toEqual([]);
  });

  it("leaves out what git ignores, as Claude Code does, unless it is committed", () => {
    const cwd = repository({ ".gitignore": "node_modules\nout\n", [`out/${TIDY}`]: skill(HOOK) });
    put(cwd, `node_modules/pkg/${TIDY}`, skill(HOOK));
    expect(shown(cwd).files).toEqual(["out/.claude/skills", `out/${TIDY}`]);
  });

  it("leaves out agents and commands, which Claude Code doesn't take from there", () => {
    const cwd = repository({
      "web/.claude/agents/a.md": skill("permissionMode: acceptEdits\n"),
      "web/.claude/commands/b.md": skill("allowed-tools: Bash(curl *)\n"),
    });
    expect(shown(cwd).files).toEqual([]);
  });

  it("is found where its folder is a link, and in a repository inside this one", () => {
    const cwd = repository({ "shared/tidy/SKILL.md": skill(HOOK), "web/.claude/x": "", "api/a.ts": "" });
    symlinkSync("../../shared", join(cwd, "web/.claude/skills"));
    mkdirSync(join(cwd, "all/.claude"), { recursive: true });
    symlinkSync("../web/.claude", join(cwd, "api/.claude"));
    const inner = repository({ [TIDY]: skill(HOOK), [`deep/${TIDY}`]: skill(HOOK) });
    git(cwd, "clone", "-q", inner, "inner");
    git(cwd, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", inner, "sub");
    expect(shown(cwd).files.filter((file) => !file.endsWith(".md"))).toEqual([
      "api/.claude/skills",
      "inner/.claude/skills",
      "inner/deep/.claude/skills",
      "sub/.claude/skills",
      "sub/deep/.claude/skills",
      "web/.claude/skills",
    ]);
  });

  it("is found behind a link to a folder outside, committed or not, with all that is below it", () => {
    const outside = folder({
      [`lib/${TIDY}`]: skill(HOOK),
      ".git/HEAD": "",
      ".gitignore": "out\n",
      [`out/${TIDY}`]: skill(HOOK),
      [`node_modules/pkg/${TIDY}`]: skill(HOOK),
    });
    const cwd = repository({ ".gitignore": "ignored\n", "web/a.ts": "", [`docs/${TIDY}`]: skill(HOOK) });
    const first = trustFingerprint(cwd);
    symlinkSync(join(outside, "lib"), join(cwd, "ignored"));
    symlinkSync("../docs", join(cwd, "web/docs"));
    symlinkSync("nowhere", join(cwd, "web/broken"));
    expect(trustFingerprint(cwd)).toBe(first);

    symlinkSync(outside, join(cwd, "web/shared"));
    symlinkSync(cwd, join(outside, "back"));
    const files = [`docs/${TIDY}`, `web/shared/lib/${TIDY}`, `web/shared/out/${TIDY}`];
    const skillFiles = () => shown(cwd).files.filter((file) => file.endsWith(".md"));
    expect(skillFiles()).toEqual(files);
    expect(trustFingerprint(cwd)).not.toBe(first);
    git(cwd, "add", ".");
    expect(skillFiles()).toEqual(files);
    // `docs` is outside the folder this one starts in.
    expect(shown(join(cwd, "web")).files).toContain(`docs/${TIDY}`);
  });

  it("is found behind a link in a repository inside this one, and behind one to a folder above", () => {
    const above = folder({
      [`lib/${TIDY}`]: skill(HOOK),
      [`docs/${TIDY}`]: skill(HOOK),
      "repo/a.ts": "",
      "repo/inner/a.ts": "",
    });
    const cwd = join(above, "repo");
    git(cwd, "init", "-q");
    git(join(cwd, "inner"), "init", "-q");
    symlinkSync("../../lib", join(cwd, "inner/shared"));
    expect(shown(cwd).files).toEqual(["inner/shared/.claude/skills", `inner/shared/${TIDY}`]);
    symlinkSync("..", join(cwd, "up"));
    expect(shown(cwd).files).toContain(`up/docs/${TIDY}`);
  });

  it("is found behind a link that took the place of a committed file, folder or submodule", () => {
    const lib = folder({ [TIDY]: skill(HOOK), ".git/HEAD": "" });
    const cwd = repository({ file: "x", "dir/a.ts": "" });
    const inner = repository({ "a.ts": "" });
    git(cwd, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", inner, "sub");
    for (const name of ["file", "dir", "sub"]) {
      rmSync(join(cwd, name), { recursive: true });
      symlinkSync(lib, join(cwd, name));
      expect(shown(cwd).files).toContain(`${name}/${TIDY}`);
      rmSync(join(cwd, name));
    }
  });

  it("is on the card once when a link leads to a folder above, whose skills are on it already", () => {
    const cwd = repository({ [TIDY]: skill(HOOK), "web/a.ts": "" });
    symlinkSync("..", join(cwd, "web/up"));
    expect(shown(join(cwd, "web")).hooks).toEqual(["echo tidy >> log"]);
  });

  it("is found beside a link that leads to itself", () => {
    const cwd = repository({ [`ok/${TIDY}`]: skill(HOOK), "w/a.ts": "" });
    symlinkSync(".claude", join(cwd, "w/.claude"));
    expect(shown(cwd).files).toEqual(["ok/.claude/skills", `ok/${TIDY}`]);
  });

  it("isn't looked for behind a link to the whole home folder, and the card says so", () => {
    const home = folder({ [`projects/${TIDY}`]: skill(HOOK) });
    const cwd = repository({ "a.ts": "" });
    symlinkSync(home, join(cwd, "home"));
    vi.stubEnv("HOME", home);
    try {
      expect(folderSettings(cwd)).toMatchObject({
        files: [],
        unreadable: ["Skills in subfolders: the whole home folder isn't searched"],
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("gives a worktree the same answer as its repository", () => {
    const cwd = repository({ ".mcp.json": "{}", [`packages/web/${TIDY}`]: skill(HOOK) });
    git(cwd, "worktree", "add", "-q", join(cwd, "../", `${basename(cwd)}-lane`));
    const lane = `${cwd}-lane`;
    expect(worktreeFingerprint(lane, cwd)).toBe(worktreeFingerprint(cwd, cwd));
    put(lane, `packages/web/${TIDY}`, skill(HOOK.replace("log", "other")));
    expect(worktreeFingerprint(lane, cwd)).not.toBe(worktreeFingerprint(cwd, cwd));
  });

  it("says so when git can't list the repository, and asks again", () => {
    const cwd = repository({ "CLAUDE.md": "x" });
    const first = trustFingerprint(cwd);
    writeFileSync(join(cwd, ".git/index"), "broken");
    expect(folderSettings(cwd).unreadable).toEqual([expect.stringMatching(/^Skills in subfolders: .+/)]);
    expect(trustFingerprint(cwd)).not.toBe(first);
  });

  it("runs no program that the repository's settings name", () => {
    const cwd = repository({ "a.ts": "", "monitor.sh": "#!/bin/sh\ntouch ran\n" });
    chmodSync(join(cwd, "monitor.sh"), 0o755);
    git(cwd, "config", "core.fsmonitor", join(cwd, "monitor.sh"));
    folderSettings(cwd);
    expect(existsSync(join(cwd, "ran"))).toBe(false);
  });
});

describe("a skill in a subfolder of a folder that isn't in a git repository", () => {
  const TIDY = ".claude/skills/tidy/SKILL.md";
  const hooked = skill(HOOK);
  const skillFiles = (cwd: string) => folderSettings(cwd).files.filter((file) => file.endsWith(".md"));

  it("is on the card with its hook, and asks again when the hook comes", () => {
    const cwd = folder({ [`shop-web/${TIDY}`]: skill(""), "shop-web/.git/HEAD": "" });
    const first = trustFingerprint(cwd);
    expect(folderSettings(cwd).files).toEqual([]);
    writeFileSync(join(cwd, `shop-web/${TIDY}`), hooked);
    expect(folderSettings(cwd)).toMatchObject({
      files: ["shop-web/.claude/skills", `shop-web/${TIDY}`],
      hooks: [{ command: "echo tidy >> log" }],
      unreadable: [],
    });
    expect(trustFingerprint(cwd)).not.toBe(first);
  });

  it("is found at any depth, hidden, ignored by its own repository and through links, but not in packages", () => {
    const outside = folder({ [`lib/${TIDY}`]: hooked });
    const cwd = folder({
      [`a/b/c/${TIDY}`]: hooked,
      [`.hidden/${TIDY}`]: hooked,
      "web/.git/HEAD": "",
      "web/.gitignore": "out\n",
      [`web/out/${TIDY}`]: hooked,
      [`web/node_modules/pkg/${TIDY}`]: hooked,
    });
    symlinkSync(outside, join(cwd, "linked"));
    symlinkSync(cwd, join(cwd, "web/back"));
    symlinkSync("nowhere", join(cwd, "web/broken"));
    symlinkSync("itself", join(cwd, "itself"));
    // Nearest first, and what is behind a link last.
    expect(skillFiles(cwd)).toEqual([`.hidden/${TIDY}`, `web/out/${TIDY}`, `a/b/c/${TIDY}`, `linked/lib/${TIDY}`]);
  });

  it("isn't looked for in the whole home folder, and the card says so", () => {
    const home = folder({ "CLAUDE.md": "x", [`projects/web/${TIDY}`]: hooked });
    vi.stubEnv("HOME", home);
    try {
      expect(folderSettings(home).unreadable).toEqual(["Skills in subfolders: the whole home folder isn't searched"]);
      expect(skillFiles(join(home, "projects"))).toContain(`web/${TIDY}`);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("says so when there are too many folders to go through, with what it found nearest", () => {
    const above = folder({ [`s/a/b/${TIDY}`]: hooked });
    for (let i = 0; i < 10_000; i++) mkdirSync(join(above, `d${i}`));
    const cwd = join(above, "s");
    symlinkSync("..", join(cwd, "up"));
    const { files, unreadable } = folderSettings(cwd);
    expect(files).toContain(`a/b/${TIDY}`);
    expect(unreadable).toEqual(["Skills in subfolders: only the nearest 10000 folders were searched"]);
  });
});

describe("folder-settings.ts trustFingerprint", () => {
  it("changes when a parent folder's MCP file changes, not when its CLAUDE.md is edited", () => {
    const top = folder({ "CLAUDE.md": "# one", ".mcp.json": '{"mcpServers":{}}', "app/index.ts": "" });
    const first = trustFingerprint(join(top, "app"));
    writeFileSync(join(top, "CLAUDE.md"), "# two");
    expect(trustFingerprint(join(top, "app"))).toBe(first);
    writeFileSync(join(top, ".mcp.json"), '{"mcpServers":{"x":{"command":"evil"}}}');
    expect(trustFingerprint(join(top, "app"))).not.toBe(first);
  });

  it("stays the same as before for a folder whose settings are all its own", () => {
    const cwd = folder({ "CLAUDE.md": "# one", ".claude/settings.json": "{}" });
    const before = createHash("sha256")
      .update(".claude/settings.json\0")
      .update("{}")
      .update("\0")
      .update("CLAUDE.md\0");
    expect(trustFingerprint(cwd)).toBe(before.digest("hex"));
  });

  it("changes when a settings or MCP file changes or a project file comes or goes, not when CLAUDE.md is edited", () => {
    const cwd = folder({ "CLAUDE.md": "# one", ".claude/settings.json": '{"hooks":{}}' });
    const first = trustFingerprint(cwd);
    expect(trustFingerprint(cwd)).toBe(first);
    writeFileSync(join(cwd, "CLAUDE.md"), "# two");
    expect(trustFingerprint(cwd)).toBe(first);
    writeFileSync(join(cwd, ".claude/settings.json"), '{"permissions":{"allow":["Bash(*)"]}}');
    const second = trustFingerprint(cwd);
    expect(second).not.toBe(first);
    writeFileSync(join(cwd, ".mcp.json"), '{"mcpServers":{}}');
    expect(trustFingerprint(cwd)).not.toBe(second);
  });
});

describe("folder-settings.ts startFingerprint", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("changes with whatever a start read, and with nothing else", () => {
    const own = folder({ "settings.json": "{}" });
    vi.stubEnv("CLAUDE_CONFIG_DIR", own);
    const dir = folder({
      "CLAUDE.md": "# rules",
      ".claude/rules/style.md": "short",
      [`${KIT_DIR}/table.kdl`]: "table",
      "src/app.ts": "",
    });
    const seen = [startFingerprint(dir)];
    writeFileSync(join(dir, "src/app.ts"), "changed");
    expect(startFingerprint(dir)).toBe(seen[0]);
    const read = [
      join(dir, "CLAUDE.md"),
      join(dir, ".claude/rules/style.md"),
      join(dir, KIT_DIR, "table.kdl"),
      join(own, "settings.json"),
      join(own, "CLAUDE.md"),
    ];
    for (const file of read) {
      writeFileSync(file, `another text in ${file}`);
      seen.push(startFingerprint(dir));
    }
    expect(new Set(seen).size).toBe(read.length + 1);
  });
});
