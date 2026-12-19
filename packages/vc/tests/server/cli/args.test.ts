import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  missingBuild,
  originAppUrlOf,
  parseArgs,
  readBrief,
  returnTargetOf,
  UsageError,
} from "../../../src/server/cli/args.js";
import { tempDir } from "../helpers.js";

const ID = "3f21c524-468e-4cbf-aa17-2f754f1e0709";

describe("server/args.ts vc", () => {
  it("parses --fork and --brief; Klådler picks the ports, so --port is refused", () => {
    expect(parseArgs(["--fork", ID, "--brief", "hi there"])).toEqual({
      fork: ID,
      continue: false,
      resume: null,
      force: false,
      brief: "hi there",
      help: false,
      permissionMode: null,
      model: null,
      returnTo: null,
      backTo: null,
    });
    expect(parseArgs([])).toMatchObject({ fork: null, brief: null });
    expect(() => parseArgs(["--port=4242"])).toThrow(UsageError);
  });
  it("--return-to takes cli or desktop; without it a desktop-app start returns to the app", () => {
    expect(parseArgs([]).returnTo).toBeNull();
    expect(parseArgs(["--return-to", "desktop"]).returnTo).toBe("desktop");
    expect(parseArgs(["--return-to=cli"]).returnTo).toBe("cli");
    expect(() => parseArgs(["--return-to", "app"])).toThrow(/cli or desktop/);
    expect(returnTargetOf(null, { CLAUDE_CODE_ENTRYPOINT: "claude-desktop" })).toBe("desktop");
    expect(returnTargetOf(null, { CLAUDE_CODE_ENTRYPOINT: "cli" })).toBe("cli");
    expect(returnTargetOf(null, {})).toBe("cli");
    expect(returnTargetOf("cli", { CLAUDE_CODE_ENTRYPOINT: "claude-desktop" })).toBe("cli");
  });

  it("--back-to takes original or copy; absent it is null (the original)", () => {
    expect(parseArgs(["--fork", "abc"]).backTo).toBeNull();
    expect(parseArgs(["--fork", "abc", "--back-to", "copy"]).backTo).toBe("copy");
    expect(parseArgs(["--back-to=original"]).backTo).toBe("original");
    expect(() => parseArgs(["--back-to", "fork"])).toThrow(UsageError);
  });

  it("opens the original desktop session in place only when vc forks the session it was started from", () => {
    const id = "11111111-2222-3333-4444-555555555555";
    const env = { CLAUDE_CODE_SESSION_ID: id, CLAUDE_CODE_HOST_SESSION_ID: `local_${id}` };
    expect(originAppUrlOf(id, env)).toBe(`claude://code/continue?session=local_${id}`);
    expect(originAppUrlOf("99999999-8888-7777-6666-555555555555", env)).toBeNull();
    expect(originAppUrlOf(id, { CLAUDE_CODE_SESSION_ID: id })).toBeNull();
    expect(originAppUrlOf(id, { ...env, CLAUDE_CODE_HOST_SESSION_ID: "cse_x/../y" })).toBeNull();
    expect(originAppUrlOf(null, env)).toBeNull();
  });

  it("--permission-mode takes the four safe modes and refuses bypassPermissions", () => {
    expect(parseArgs(["--permission-mode", "default"]).permissionMode).toBe("default");
    expect(parseArgs(["--permission-mode=plan"]).permissionMode).toBe("plan");
    expect(() => parseArgs(["--permission-mode", "bypassPermissions"])).toThrow(/must be one of/);
    expect(() => parseArgs(["--permission-mode", "dontAsk"])).toThrow(UsageError);
  });
  it("--model takes a model alias or name, and refuses anything else", () => {
    expect(parseArgs(["--model", "sonnet"]).model).toBe("sonnet");
    expect(parseArgs(["--model=claude-opus-5-5[1m]"]).model).toBe("claude-opus-5-5[1m]");
    expect(() => parseArgs(["--model", "a b"])).toThrow(UsageError);
  });
  it("--continue takes --force; neither goes with --fork, and --force needs --continue", () => {
    expect(parseArgs(["--continue"])).toMatchObject({ continue: true, force: false, fork: null });
    expect(parseArgs(["--continue", "--force"])).toMatchObject({ continue: true, force: true });
    expect(() => parseArgs(["--continue", "--fork", ID])).toThrow(/cannot be used together/);
    expect(() => parseArgs(["--force"])).toThrow(/only goes with --continue/);
  });
  it("--resume takes a session id and goes with neither --continue nor --fork", () => {
    expect(parseArgs(["--resume", ID])).toMatchObject({ resume: ID, continue: false, fork: null });
    expect(() => parseArgs(["--resume", "../x"])).toThrow(/needs a session id/);
    expect(() => parseArgs(["--resume", ID, "--continue"])).toThrow(/cannot be used together/);
    expect(() => parseArgs(["--resume", ID, "--fork", ID])).toThrow(/cannot be used together/);
  });
  it("--host is refused, unknown flags and missing values too, and the retired subcommands", () => {
    expect(() => parseArgs(["--host", "0.0.0.0"])).toThrow(UsageError);
    expect(() => parseArgs(["--host=0.0.0.0"])).toThrow(/127.0.0.1 only/);
    expect(() => parseArgs(["--fork"])).toThrow(/needs a value/);
    expect(() => parseArgs(["--fork", "--continue"])).toThrow(/needs a value/);
    expect(() => parseArgs(["--bogus"])).toThrow(/Unknown/);
    for (const gone of ["show", "doctor", "decisions", "why", "check", "mcp", "--no-open", "--dev"])
      expect(() => parseArgs([gone])).toThrow(/Unknown argument/);
  });
  it("--brief reads a file when one exists", () => {
    const f = join(tempDir(), "brief.md");
    writeFileSync(f, "from file");
    expect(readBrief(f)).toBe("from file");
    expect(readBrief("plain text")).toBe("plain text");
    expect(() => readBrief("   ")).toThrow(UsageError);
  });
  it("a missing screen runtime build prints the build command", () => {
    const root = tempDir();
    expect(missingBuild(root)).toContain(`npm --prefix ${root} run build`);
    mkdirSync(join(root, "dist", "runtime"), { recursive: true });
    writeFileSync(join(root, "dist", "runtime", "runtime.js"), "");
    writeFileSync(join(root, "dist", "runtime", "live.js"), "");
    expect(missingBuild(root)).toBeNull();
  });
});
