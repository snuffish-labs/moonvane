import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CLI_USAGE, dirFromArgv, launchCommand, parseCliArgs } from "../../../src/main/app/cli-launch.js";

const roots: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "kladler-cli-"));
  roots.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of roots.splice(0, roots.length)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("dirFromArgv", () => {
  it("extracts --dir <path> and --dir=<path> before --, falling back to envDir", () => {
    expect(dirFromArgv(["--dir", "/repo"])).toBe("/repo");
    expect(dirFromArgv(["--dir=/repo/sub"])).toBe("/repo/sub");
    expect(dirFromArgv(["--dir", "/first", "--dir", "/second"])).toBe("/second");
    expect(dirFromArgv(["--", "--dir", "/ignored"])).toBeNull();
    expect(dirFromArgv(["--other"], "/from-env")).toBe("/from-env");
    expect(dirFromArgv(["--dir", "/flag"], "/from-env")).toBe("/flag");
    expect(dirFromArgv([], "")).toBeNull();
  });
});

describe("parseCliArgs", () => {
  it("resolves . and relative/absolute/symlinked folders against cwd", () => {
    const base = tempDir();
    const sub = join(base, "my-app");
    mkdirSync(sub);
    const link = join(base, "app-link");
    symlinkSync(sub, link);

    expect(parseCliArgs(["."], base)).toEqual({ help: false, dir: realpathSync(base), extra: [] });
    expect(parseCliArgs(["./my-app"], base)).toEqual({ help: false, dir: realpathSync(sub), extra: [] });
    expect(parseCliArgs([sub], tmpdir())).toEqual({ help: false, dir: realpathSync(sub), extra: [] });
    expect(parseCliArgs([link], base)).toEqual({ help: false, dir: realpathSync(sub), extra: [] });
    expect(parseCliArgs(["--dir", "my-app"], base)).toEqual({ help: false, dir: realpathSync(sub), extra: [] });
    expect(parseCliArgs(["--dir=my-app"], base)).toEqual({ help: false, dir: realpathSync(sub), extra: [] });
  });

  it("handles no folder, --help, and forwarded extra/pass-through args", () => {
    const base = tempDir();
    expect(parseCliArgs([], base)).toEqual({ help: false, dir: null, extra: [] });
    expect(parseCliArgs(["--help"], base)).toEqual({ help: true, dir: null, extra: [] });
    expect(parseCliArgs(["-h"], base)).toEqual({ help: true, dir: null, extra: [] });
    expect(CLI_USAGE).toContain("moonvane [folder]");
    expect(CLI_USAGE).toContain("[-- <session args...>]");
    expect(parseCliArgs([".", "--", "--continue", "--model", "opus"], base)).toEqual({
      help: false,
      dir: realpathSync(base),
      extra: ["--", "--continue", "--model", "opus"],
    });
    expect(parseCliArgs(["--user-data-dir=/tmp/p", "."], base)).toEqual({
      help: false,
      dir: realpathSync(base),
      extra: ["--user-data-dir=/tmp/p"],
    });
  });

  it("rejects missing paths, files, missing --dir value, and multiple positional folders", () => {
    const base = tempDir();
    const file = join(base, "README.md");
    writeFileSync(file, "# hi\n");

    expect(() => parseCliArgs(["does-not-exist"], base)).toThrow(/does not exist/);
    expect(() => parseCliArgs([file], base)).toThrow(/is a file, not a folder/);
    expect(() => parseCliArgs(["--dir"], base)).toThrow(/requires a folder path/);
    expect(() => parseCliArgs(["--dir="], base)).toThrow(/requires a folder path/);
    expect(() => parseCliArgs([".", "other"], base)).toThrow(/at most one folder/);
  });
});

describe("launchCommand", () => {
  it("uses MoonVane.app binary on macOS when present, or open -a when only the bundle exists", () => {
    const appBin = "/Applications/MoonVane.app/Contents/MacOS/MoonVane";
    expect(
      launchCommand({
        dir: "/work/repo",
        extra: ["--", "--continue"],
        platform: "darwin",
        home: "/Users/snuffish",
        packageRoot: "/repo",
        exists: (p) => p === appBin,
      }),
    ).toEqual({
      command: appBin,
      args: ["--dir", "/work/repo", "--", "--continue"],
    });

    const userBundle = "/Users/snuffish/Applications/MoonVane.app";
    expect(
      launchCommand({
        dir: "/work/repo",
        extra: [],
        platform: "darwin",
        home: "/Users/snuffish",
        packageRoot: "/repo",
        exists: (p) => p === userBundle,
      }),
    ).toEqual({
      command: "open",
      args: ["-a", userBundle, "--args", "--dir", "/work/repo"],
    });

    expect(
      launchCommand({
        dir: null,
        extra: [],
        platform: "darwin",
        home: "/Users/snuffish",
        packageRoot: "/repo",
        exists: (p) => p === userBundle,
      }),
    ).toEqual({
      command: "open",
      args: ["-a", userBundle],
    });
  });

  it("falls back to the local Electron binary on Linux or a dev checkout, and fails loudly when missing", () => {
    const localElectron = "/repo/node_modules/.bin/electron";
    expect(
      launchCommand({
        dir: "/work/repo",
        extra: ["--", "--continue"],
        platform: "linux",
        home: "/home/snuffish",
        packageRoot: "/repo",
        exists: (p) => p === localElectron,
      }),
    ).toEqual({
      command: localElectron,
      args: ["/repo", "--dir", "/work/repo", "--", "--continue"],
    });

    expect(() =>
      launchCommand({
        dir: null,
        extra: [],
        platform: "linux",
        home: "/home/snuffish",
        packageRoot: "/repo",
        exists: () => false,
      }),
    ).toThrow(/Could not find MoonVane\.app or a local Electron binary/);
  });
});

describe("bin/moonvane.mjs", () => {
  it("is wired in package.json bin with a node shebang and executable permissions", () => {
    const repoRoot = resolve(import.meta.dirname, "..", "..", "..");
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      bin?: Record<string, string>;
    };
    expect(pkg.bin?.moonvane).toBe("bin/moonvane.mjs");
    const binPath = join(repoRoot, "bin", "moonvane.mjs");
    const source = readFileSync(binPath, "utf8");
    expect(source.startsWith("#!/usr/bin/env node\n")).toBe(true);
    expect(source).toContain("../dist/main/app/cli-launch.js");
    // Verify mode check doesn't fail on a fresh checkout where chmod +x is tracked in git.
    const mode = statSync(binPath).mode;
    expect(mode & 0o111).not.toBe(0);
  });
});
