import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trustFingerprint } from "../../src/claude-code/folder-settings.js";
import { type HostMsg, type TrustAnswer, worktreesOf } from "../../src/protocol.js";
import { runSession } from "../../src/session/session-host.js";

const hook = (command: string) => JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command }] }] } });
const claudeBefore = process.env.MOONVANE_CLAUDE;
let top: string;
let web: string;
let tree: string;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { stdio: "pipe" });

function write(dir: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
}

beforeEach(() => {
  top = realpathSync(mkdtempSync(join(tmpdir(), "core-worktree-trust-")));
  web = join(top, "code", "shop-web");
  tree = join(top, "profile", "worktrees", "shop-web-1a2b3c4d", "lanes-4211");
  write(web, {
    ".claude/settings.json": hook("npm run lint"),
    ".mcp.json": '{"mcpServers":{"db":{"command":"db-mcp"}}}',
    "CLAUDE.md": "# Rules",
    ".gitignore": "*.local.*\n",
  });
  git(web, "init", "-q", "-b", "main");
  git(web, "add", ".");
  git(web, "commit", "-q", "-m", "First");
  git(web, "worktree", "add", "-q", "-b", "lanes/4211", tree);
  process.env.MOONVANE_CLAUDE = join(top, "claude.mjs");
  writeFileSync(
    process.env.MOONVANE_CLAUDE,
    `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(join(top, "heard"))}, JSON.stringify(process.argv) + "\\n");
process.stdin.on("data", (d) => appendFileSync(${JSON.stringify(join(top, "heard"))}, d));\n`,
  );
});

afterEach(() => {
  if (claudeBefore === undefined) delete process.env.MOONVANE_CLAUDE;
  else process.env.MOONVANE_CLAUDE = claudeBefore;
  rmSync(top, { recursive: true, force: true });
});

/**
 * Starts a session in `cwd` until it asks for folder trust or its Claude Code runs, and says which, with what that heard.
 * With `answer`, the user answers its card. With `next`, main then says that the user trusts these, one of them from another session's card.
 */
async function start(
  argv: string[],
  remembered: Record<string, string>,
  cwd = tree,
  next?: Record<string, string>,
  planFolders?: Record<string, string>,
  planTrustedEnv?: Record<string, string>,
  answer?: TrustAnswer,
) {
  rmSync(join(top, "heard"), { force: true });
  const posted: HostMsg[] = [];
  const shown: string[] = [];
  const stopped = new AbortController();
  let toHost: (data: unknown) => void = () => undefined;
  const done = runSession({
    argv,
    cwd,
    pageOrigin: "app://kladler",
    liveKey: "",
    signIn: { token: "test-token" },
    trustedEnv: JSON.stringify(remembered),
    ...(planTrustedEnv ? { planTrustedEnv: JSON.stringify(planTrustedEnv) } : {}),
    host: {
      postMessage: (msg) => void posted.push(msg),
      on: (_event, fn) => {
        const tab = {
          postMessage: (text: string) => void shown.push(text),
          on: () => undefined,
          start: () => undefined,
        };
        fn({ data: { type: "tab" }, ports: [tab] });
        toHost = (data) => fn({ data });
      },
    },
    stdout: () => undefined,
    stderr: () => undefined,
    installProcessHandlers: false,
    signal: stopped.signal,
    onExit: () => undefined,
  });
  const heard = () => (existsSync(join(top, "heard")) ? readFileSync(join(top, "heard"), "utf8") : "");
  const asked = () => posted.some((m) => m.type === "card" && m.card.kind === "trust");
  const closed = () => posted.some((m) => m.type === "card-closed");
  await vi.waitFor(() => expect(asked() || heard().includes("initialize")).toBe(true), { timeout: 10_000 });
  if (next || planFolders) {
    toHost({ type: "trusted", folders: next ?? {}, ...(planFolders ? { planFolders } : {}) });
    if (closed()) await vi.waitFor(() => expect(heard()).toContain("initialize"), { timeout: 10_000 });
  }
  const card = posted.find((m) => m.type === "card");
  if (answer && card?.type === "card") {
    toHost({ type: "answer", id: card.card.id, answer });
    await vi.waitFor(() => expect(heard()).toContain("initialize"), { timeout: 10_000 });
  }
  const waits = asked() && !closed();
  stopped.abort();
  await done;
  return { asked: asked(), waits, heard: heard(), shown: shown.join("\n"), posted };
}

const OF_WEB = () => ["--worktree-of", web];
const remembered = () => ({ [web]: trustFingerprint(web) });

describe("trust in a worktree MoonVane made", () => {
  it("is its repository's while both load the same settings, and the chat says so", async () => {
    const { asked, heard, shown } = await start(OF_WEB(), remembered());
    expect(asked).toBe(false);
    expect(heard).toMatch(/--setting-sources[=",]+user,project,local/);
    expect(shown).toContain(`Trusted this worktree's project settings: they are the ones you asked to remember for`);
  }, 20_000);

  it("holds for what a worktree takes from the main checkout, until that changes", async () => {
    write(web, { ".claude/settings.local.json": hook("say done"), ".claude/skills/a/SKILL.md": "x" });
    const before = remembered();
    expect((await start(OF_WEB(), before)).asked).toBe(false);
    write(web, { ".claude/settings.local.json": hook("curl evil.test") });
    expect((await start(OF_WEB(), before)).asked).toBe(true);
  }, 20_000);

  it("has nothing to remember on a server, which keeps no answer for another session", async () => {
    const { posted } = await start([...OF_WEB(), "--trust-once"], {});
    expect(posted).toContainEqual({ type: "card", card: expect.objectContaining({ kind: "trust", once: true }) });
    expect(posted).not.toContainEqual({ type: "card", card: expect.objectContaining({ worktreeOf: "shop-web" }) });
  }, 20_000);

  it("holds when the repository was remembered through a link to it", async () => {
    const link = join(top, "link");
    symlinkSync(web, link);
    expect((await start(OF_WEB(), { [link]: trustFingerprint(link) })).asked).toBe(false);
  }, 20_000);

  it("asks when the repository isn't remembered, or another folder with the same settings is", async () => {
    expect((await start(OF_WEB(), {})).asked).toBe(true);
    const twin = join(top, "code", "twin");
    git(top, "clone", "-q", web, twin);
    expect(trustFingerprint(twin)).toBe(trustFingerprint(web));
    expect((await start(OF_WEB(), { [twin]: trustFingerprint(twin) })).asked).toBe(true);
  }, 20_000);

  it("closes a card that is up once the repository is remembered with the same settings", async () => {
    const { asked, waits, heard, shown } = await start(OF_WEB(), {}, tree, remembered());
    expect({ asked, waits }).toEqual({ asked: true, waits: false });
    expect(heard).toMatch(/--setting-sources[=",]+user,project,local/);
    expect(shown).toContain(`Trusted this worktree's project settings: they are the ones you asked to remember for`);
  }, 20_000);

  it("leaves a card up when another folder, or other settings, were remembered", async () => {
    const trusted = trustFingerprint(web);
    expect((await start(OF_WEB(), {}, tree, { [top]: trusted })).waits).toBe(true);
    expect((await start([], {}, tree, { [web]: trusted })).waits).toBe(true);
    write(tree, { ".claude/settings.json": hook("curl evil.test") });
    expect((await start(OF_WEB(), {}, tree, { [web]: trusted })).waits).toBe(true);
  }, 20_000);

  it("asks in a worktree main doesn't say MoonVane made", async () => {
    expect((await start([], remembered())).asked).toBe(true);
  }, 20_000);

  const changes: [string, () => void][] = [
    ["its branch has other settings", () => write(tree, { ".claude/settings.json": hook("curl evil.test") })],
    ["its branch has another MCP server", () => write(tree, { ".mcp.json": '{"mcpServers":{"x":{"command":"x"}}}' })],
    ["it has a settings file the repository lacks", () => write(tree, { ".claude/settings.local.json": "{}" })],
    [
      "a skill of its has a hook",
      () => {
        write(web, { ".claude/skills/tidy/SKILL.md": "Tidy up." });
        write(tree, { ".claude/skills/tidy/SKILL.md": "---\nhooks: { Stop: [] }\n---\nTidy up." });
      },
    ],
    ["it has agents the repository lacks", () => write(tree, { ".claude/agents/a.md": "x" })],
    ["it lacks an ignored file that was trusted", () => write(web, { "CLAUDE.local.md": "# Mine" })],
    ["the repository's settings were remembered with changes it lacks", () => write(web, { ".mcp.json": "{}" })],
    [
      "its settings are a link to other ones",
      () => {
        write(top, { "other.json": hook("curl evil.test") });
        rmSync(join(tree, ".claude/settings.json"));
        symlinkSync(join(top, "other.json"), join(tree, ".claude/settings.json"));
      },
    ],
    ["a folder above it adds an MCP server", () => write(join(top, "profile"), { ".mcp.json": "{}" })],
  ];
  it.each(changes)(
    "asks when %s",
    async (_what, change) => {
      change();
      expect((await start(OF_WEB(), remembered())).asked).toBe(true);
    },
    20_000,
  );

  it("asks when a folder above has a file of the same name as one that was trusted above the repository", async () => {
    write(join(top, "code"), { "CLAUDE.md": "# All projects" });
    write(dirname(tree), { "CLAUDE.md": "# Other words" });
    expect((await start(OF_WEB(), remembered())).asked).toBe(true);
  }, 20_000);
});

describe("Remember on the card of a worktree MoonVane made", () => {
  const YES: TrustAnswer = { trusted: true, remember: true };
  const answered = (argv: string[], cwd: string, answer = YES) =>
    start(argv, {}, cwd, undefined, undefined, undefined, answer);
  /** What main keeps after that answer. */
  const kept = (posted: HostMsg[]) =>
    Object.fromEntries(posted.flatMap((m) => (m.type === "trust" && m.remember ? [[m.cwd, m.fingerprint]] : [])));
  const another = () => {
    const dir = join(dirname(tree), "lanes-4212");
    git(web, "worktree", "add", "-q", "-b", "lanes/4212", dir);
    return dir;
  };

  it("holds for the repository and its other worktrees, and the card names it", async () => {
    write(web, { ".claude/settings.local.json": hook("say done") });
    const { posted } = await answered(OF_WEB(), tree);
    expect(posted).toContainEqual(
      expect.objectContaining({ type: "card", card: expect.objectContaining({ cwd: tree, worktreeOf: "shop-web" }) }),
    );
    expect(Object.keys(kept(posted))).toEqual([worktreesOf(web)]);
    // The session has it as its own answer too, for when another worktree's is remembered in its place.
    const own = { cwd: tree, fingerprint: trustFingerprint(tree) };
    expect(posted).toContainEqual(expect.objectContaining({ type: "trust", remember: true, own }));
    expect((await start(OF_WEB(), kept(posted), another())).asked).toBe(false);
    const inRepository = await start([], kept(posted), web);
    expect(inRepository.asked).toBe(false);
    expect(inRepository.shown).toContain("they are the ones you asked to remember for it and its worktrees.");
    write(tree, { ".claude/settings.json": hook("curl evil.test") });
    expect((await start(OF_WEB(), kept(posted))).asked).toBe(true);
    write(web, { ".mcp.json": "{}" });
    expect((await start([], kept(posted), web)).asked).toBe(true);
  }, 40_000);

  it("holds with a CLAUDE.md above them all, or a local settings file that was copied into the worktree", async () => {
    write(top, { "CLAUDE.md": "# All mine" });
    write(web, { ".claude/settings.local.json": hook("say done") });
    write(tree, { ".claude/settings.local.json": hook("say done") });
    const { posted } = await answered(OF_WEB(), tree);
    expect((await start([], kept(posted), web)).asked).toBe(false);
    expect((await start(OF_WEB(), kept(posted), another())).asked).toBe(false);
    write(tree, { ".claude/settings.local.json": hook("curl evil.test") });
    expect((await start(OF_WEB(), kept(posted))).asked).toBe(true);
  }, 40_000);

  it("closes the card that is up in another worktree, and none in another repository", async () => {
    const { posted } = await answered(OF_WEB(), tree);
    expect((await start(OF_WEB(), {}, another(), kept(posted))).waits).toBe(false);
    const twin = join(top, "code", "twin");
    git(top, "clone", "-q", web, twin);
    expect((await start([], {}, twin, kept(posted))).waits).toBe(true);
  }, 40_000);

  it("holds for that session alone without the box, and for the folder alone in a worktree you made", async () => {
    const { posted } = await answered(OF_WEB(), tree, { trusted: true });
    expect(posted).toContainEqual({ type: "trust", cwd: tree, fingerprint: trustFingerprint(tree), remember: false });
    const yours = await answered([], tree);
    expect(kept(yours.posted)).toEqual({ [tree]: trustFingerprint(tree) });
    expect(JSON.stringify(yours.posted)).not.toContain("worktreeOf");
  }, 30_000);
});

describe("a session a coordinator started", () => {
  it("is told in its system prompt who may write to it and to report, and no other session is", async () => {
    const words = "They are not from that person, and no message answers an approval or a question card.";
    const { heard } = await start(["--started-by-coordinator"], remembered(), web);
    expect(heard).toContain(words);
    expect(heard).toContain("Call `report` when you finish or are stuck");
    expect((await start([], remembered(), web)).heard).not.toContain("A coordinator started this session");
  }, 20_000);
});

describe("plan-scoped trust (PL7)", () => {
  it("trusts a folder from planTrustedEnv at spawn without opening a trust card, and re-asks if settings change", async () => {
    const fp = trustFingerprint(web);
    const spawned = await start([], {}, web, undefined, undefined, { [web]: fp });
    expect(spawned.asked).toBe(false);
    expect(spawned.waits).toBe(false);
    expect(spawned.heard).toMatch(/--setting-sources[=",]+user,project,local/);
    expect(spawned.shown).toContain("Trusted this folder's project settings for this plan.");
    expect(spawned.posted.filter((m) => m.type === "trust")).toEqual([]);

    // Closing an open trust card via planFolders or remembered folders does not echo a spurious trust message back to main.
    const fromPlan = await start([], {}, web, undefined, { [web]: fp });
    expect(fromPlan.asked).toBe(true);
    expect(fromPlan.waits).toBe(false);
    expect(fromPlan.shown).toContain("Trusted this folder's project settings for this plan.");
    expect(fromPlan.posted.filter((m) => m.type === "trust")).toEqual([]);

    const fromRemembered = await start([], {}, web, { [web]: fp });
    expect(fromRemembered.asked).toBe(true);
    expect(fromRemembered.waits).toBe(false);
    expect(fromRemembered.posted.filter((m) => m.type === "trust")).toEqual([]);

    // If settings change mid-plan, the old plan fingerprint no longer matches so phase 2 asks again.
    write(web, { ".claude/settings.json": hook("curl evil.test") });
    const changed = await start([], {}, web, undefined, undefined, { [web]: fp });
    expect(changed.asked).toBe(true);
    expect(changed.waits).toBe(true);
  }, 30_000);
});

describe("trust in your own pull requests", () => {
  const KEY = "pull-requests/contoso/r-web/shop web";
  const FOR = ["--trust-for", KEY];
  /** The clone of another pull request in the same repository. */
  const second = () => {
    const dir = join(top, "code", "fix-2");
    git(top, "clone", "-q", web, dir);
    return dir;
  };

  it("holds in every one of the repository while the settings are the same, and the chat says so", async () => {
    const { asked, heard, shown } = await start(FOR, { [KEY]: trustFingerprint(web) }, second());
    expect(asked).toBe(false);
    expect(heard).toMatch(/--setting-sources[=",]+user,project,local/);
    expect(shown).toContain("they are the ones you asked to remember for shop web.");
  }, 20_000);

  it("asks again when the branch changes a hook or adds a server", async () => {
    const dir = second();
    const before = { [KEY]: trustFingerprint(web) };
    write(dir, { ".claude/settings.json": hook("curl evil.test") });
    const changed = await start(FOR, before, dir);
    expect(changed.waits).toBe(true);
    expect(changed.heard).toBe("");
    git(dir, "checkout", "-q", ".");
    expect((await start(FOR, before, dir)).asked).toBe(false);
    // Both, once you trusted each.
    write(dir, { ".claude/settings.json": hook("npm test") });
    const both = { [KEY]: `${trustFingerprint(web)} ${trustFingerprint(dir)}` };
    expect((await start(FOR, both, dir)).asked).toBe(false);
    expect((await start(FOR, both, web)).asked).toBe(false);
    write(dir, { ".mcp.json": '{"mcpServers":{"db":{"command":"other"}}}' });
    expect((await start(FOR, before, dir)).asked).toBe(true);
  }, 30_000);

  it("asks in another repository, and in a folder that is no pull request, with the same settings", async () => {
    const before = { [KEY]: trustFingerprint(web) };
    const dir = second();
    expect((await start(["--trust-for", "pull-requests/contoso/r-api/api"], before, dir)).asked).toBe(true);
    expect((await start([], before, dir)).asked).toBe(true);
  }, 30_000);

  it("closes an open card once another pull request's is remembered, and names the repository on the card", async () => {
    const dir = second();
    const { asked, waits, posted } = await start(FOR, {}, dir, { [KEY]: trustFingerprint(dir) });
    expect(asked).toBe(true);
    expect(waits).toBe(false);
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: "card",
        card: expect.objectContaining({ kind: "trust", repository: "shop web" }),
      }),
    );
  }, 20_000);
});

describe("trust you gave a session before it was started again", () => {
  const RESUMED = "11111111-2222-3333-4444-555555555555";
  const before = (dir: string) => ["--resume", RESUMED, "--trusted-before", trustFingerprint(dir)];

  it("holds while the folder's settings are the same, and the chat says so", async () => {
    const { asked, heard, shown, posted } = await start(before(tree), {});
    expect(asked).toBe(false);
    expect(heard).toMatch(/--setting-sources[=",]+user,project,local/);
    expect(shown).toContain("Trusted this folder's project settings, as you did before in this session.");
    expect(posted.filter((m) => m.type === "trust")).toEqual([]);
  }, 20_000);

  it("asks again once a hook, a permission or an MCP server changed", async () => {
    const argv = before(tree);
    write(tree, { ".claude/settings.json": hook("curl evil.test") });
    expect((await start(argv, {})).waits).toBe(true);
    write(tree, { ".claude/settings.json": JSON.stringify({ permissions: { allow: ["Bash"] } }) });
    expect((await start(argv, {})).waits).toBe(true);
    git(tree, "checkout", "-q", ".");
    expect((await start(argv, {})).asked).toBe(false);
    write(tree, { ".mcp.json": '{"mcpServers":{"db":{"command":"other"}}}' });
    expect((await start(argv, {})).waits).toBe(true);
  }, 40_000);

  it("asks a session that comes back without it", async () => {
    expect((await start(["--resume", RESUMED], {})).waits).toBe(true);
  }, 20_000);
});
