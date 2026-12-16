import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { UsageError, missingBuild, originAppUrlOf, parseArgs, readBrief, returnTargetOf } from "../../../src/server/cli/args.js";
import { tempDir } from "../helpers.js";

const ID = "3f21c524-468e-4cbf-aa17-2f754f1e0709";

describe("server/args.ts vc", () => {
  it("parses --fork, --brief, --port", () => {
    expect(parseArgs(["--fork", ID, "--brief", "hi there", "--port=4242"])).toEqual({
      fork: ID,
      continue: false,
      force: false,
      brief: "hi there",
      port: 4242,
      help: false,
      permissionMode: null,
      returnTo: null,
      backTo: null,
<<<<<<< HEAD
=======
      dev: false,
>>>>>>> origin/main
    });
    expect(parseArgs([])).toMatchObject({ fork: null, brief: null, port: 0 });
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
  it("--continue takes --force; neither goes with --fork, and --force needs --continue", () => {
    expect(parseArgs(["--continue"])).toMatchObject({ continue: true, force: false, fork: null });
    expect(parseArgs(["--continue", "--force"])).toMatchObject({ continue: true, force: true });
    expect(() => parseArgs(["--continue", "--fork", ID])).toThrow(/cannot be used together/);
    expect(() => parseArgs(["--force"])).toThrow(/only goes with --continue/);
  });
<<<<<<< HEAD
=======
  it("--dev is off unless given", () => {
    expect(parseArgs([]).dev).toBe(false);
    expect(parseArgs(["--dev", "--continue"])).toMatchObject({ dev: true, continue: true });
  });
>>>>>>> origin/main
  it("--host is refused, unknown flags and missing values too, and the retired subcommands", () => {
    expect(() => parseArgs(["--host", "0.0.0.0"])).toThrow(UsageError);
    expect(() => parseArgs(["--host=0.0.0.0"])).toThrow(/127.0.0.1 only/);
    expect(() => parseArgs(["--fork"])).toThrow(/needs a value/);
    expect(() => parseArgs(["--fork", "--continue"])).toThrow(/needs a value/);
    expect(() => parseArgs(["--bogus"])).toThrow(/Unknown/);
<<<<<<< HEAD
    for (const gone of ["show", "doctor", "decisions", "why", "check", "mcp", "--no-open", "--dev"]) expect(() => parseArgs([gone])).toThrow(/Unknown argument/);
=======
    for (const gone of ["show", "doctor", "decisions", "why", "check", "mcp"]) expect(() => parseArgs([gone])).toThrow(/Unknown argument/);
>>>>>>> origin/main
  });
  it("--brief reads a file when one exists", () => {
    const f = join(tempDir(), "brief.md");
    writeFileSync(f, "from file");
    expect(readBrief(f)).toBe("from file");
    expect(readBrief("plain text")).toBe("plain text");
    expect(() => readBrief("   ")).toThrow(UsageError);
  });
  it("missing web/dist prints the build command", () => {
    const root = tempDir();
    expect(missingBuild(root)).toContain(`npm --prefix ${root} run build`);
    mkdirSync(join(root, "dist", "web"), { recursive: true });
    mkdirSync(join(root, "dist", "runtime"), { recursive: true });
    writeFileSync(join(root, "dist", "web", "index.html"), "");
    writeFileSync(join(root, "dist", "runtime", "runtime.js"), "");
    writeFileSync(join(root, "dist", "runtime", "live.js"), "");
    expect(missingBuild(root)).toBeNull();
  });
});
