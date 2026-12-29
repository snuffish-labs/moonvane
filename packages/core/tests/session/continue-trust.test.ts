import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { trustFingerprint } from "../../src/claude-code/folder-settings.js";
import type { Card, HostMsg } from "../../src/protocol.js";
import type { HostPort } from "../../src/runtime/pool.js";

const PAST = "11111111-2222-3333-4444-555555555555";
const root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-continue-")));
const project = join(root, "project");
const started = join(root, "args.json");

let runSession: typeof import("../../src/session/session-host.js").runSession;

beforeAll(async () => {
  vi.stubEnv("HOME", root);
  vi.stubEnv("USERPROFILE", root);
  // A Claude Code CLI that notes how it was started and never answers.
  const cli = join(root, "claude.mjs");
  writeFileSync(
    cli,
    `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(started)}, JSON.stringify(process.argv));\nprocess.stdin.resume();\n`,
  );
  vi.stubEnv("MOONVANE_CLAUDE", cli);
  mkdirSync(join(project, ".claude"), { recursive: true });
  const hook = { type: "command", command: "echo hi" };
  writeFileSync(
    join(project, ".claude", "settings.json"),
    JSON.stringify({ hooks: { SessionStart: [{ hooks: [hook] }] } }),
  );
  const transcripts = join(root, ".claude", "projects", "project");
  mkdirSync(transcripts, { recursive: true });
  writeFileSync(join(transcripts, `${PAST}.jsonl`), `${JSON.stringify({ cwd: project })}\n`);
  // The projects folder is read from the home folder when the module loads.
  ({ runSession } = await import("../../src/session/session-host.js"));
});

beforeEach(() => rmSync(started, { force: true }));

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** Continues the past session, answering its trust card, and returns the cards it asked and the CLI's settings. */
async function continuePast(trusted: boolean, remembered: Record<string, string> = {}, args: string[] = []) {
  const cards: Card[] = [];
  let answer = (_data: unknown): void => undefined;
  const host: HostPort = {
    on: (_event, fn) => {
      answer = (data) => fn({ data });
    },
    postMessage: (msg: HostMsg) => {
      if (msg.type !== "card") return;
      cards.push(msg.card);
      queueMicrotask(() => answer({ type: "answer", id: msg.card.id, answer: { trusted } }));
    },
  };
  let stop = (_reason: string): void => undefined;
  const done = runSession({
    argv: ["--fork", PAST, ...args],
    cwd: root,
    pageOrigin: "app://moonvane",
    liveKey: "",
    signIn: { token: "test-token" },
    trustedEnv: JSON.stringify(remembered),
    host,
    stdout: () => undefined,
    stderr: () => undefined,
    installProcessHandlers: false,
    onStopReady: (fn) => {
      stop = fn;
    },
    onExit: () => undefined,
  });
  await vi.waitFor(() => expect(existsSync(started) && readFileSync(started, "utf8")).toBeTruthy(), {
    timeout: 10_000,
  });
  const argv = (JSON.parse(readFileSync(started, "utf8")) as string[]).join(" ");
  stop("stopped");
  await done;
  return { asked: cards.map((c) => c.kind), sources: /--setting-sources[= ](\S*)/.exec(argv)?.[1] };
}

describe("continuing a past session", () => {
  it("asks for trust and leaves the project's settings out after a no", async () => {
    expect(await continuePast(false)).toEqual({ asked: ["trust"], sources: "user" });
  }, 20_000);

  it("loads the project's settings after a yes", async () => {
    expect(await continuePast(true)).toEqual({ asked: ["trust"], sources: "user,project,local" });
  }, 20_000);

  it("doesn't ask while the folder's remembered settings are the same", async () => {
    const remembered = { [project]: trustFingerprint(project) };
    expect(await continuePast(false, remembered)).toEqual({ asked: [], sources: "user,project,local" });
  }, 20_000);

  it("asks in the past session's folder when main named another as a worktree MoonVane made", async () => {
    const twin = join(root, "twin");
    cpSync(project, twin, { recursive: true });
    const remembered = { [twin]: trustFingerprint(twin) };
    expect((await continuePast(false, remembered, ["--worktree-of", twin])).asked).toEqual(["trust"]);
  }, 20_000);

  it("asks in the past session's folder when the trust given before was in another", async () => {
    const before = ["--trusted-before", trustFingerprint(project)];
    expect((await continuePast(false, {}, before)).asked).toEqual(["trust"]);
  }, 20_000);
});
