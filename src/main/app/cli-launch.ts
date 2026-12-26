// Pure CLI argument parsing and launch command resolution for `moonvane [folder]` (MM6c). No Electron import here.

import { existsSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export const CLI_USAGE = [
  "Usage: moonvane [folder] [-- <session args...>]",
  "",
  "Opens MoonVane and starts a session in folder (for example: moonvane .).",
  "With no folder, opens or focuses MoonVane.",
].join("\n");

export interface ParsedCliArgs {
  help: boolean;
  dir: string | null;
  extra: string[];
}

export interface LaunchCommand {
  command: string;
  args: string[];
}

export interface LaunchOptions {
  dir: string | null;
  extra: readonly string[];
  platform: NodeJS.Platform;
  home: string;
  packageRoot: string;
  exists?: (path: string) => boolean;
}

/** Reads a `--dir` value at index `i`, returning the parsed value and index step, or null if `argv[i]` is not `--dir`. */
function readDirFlag(argv: readonly string[], i: number): { value: string; step: number } | null {
  const arg = argv[i] ?? "";
  if (arg === "--dir") return { value: argv[i + 1] ?? "", step: 1 };
  if (arg.startsWith("--dir=")) return { value: arg.slice("--dir=".length), step: 0 };
  return null;
}

/** Resolves `rawDir` against `cwd`, validating that it exists and is a directory, and returns its canonical path. */
function resolveDirectory(rawDir: string, cwd: string): string {
  const resolved = resolve(cwd, rawDir);
  const stat = statSync(resolved, { throwIfNoEntry: false });
  if (!stat) throw new Error(`The folder ${resolved} does not exist.`);
  if (!stat.isDirectory()) throw new Error(`${resolved} is a file, not a folder. Pass a project folder.`);
  return realpathSync(resolved);
}

/** Extracts `--dir <path>` or `--dir=<path>` before `--`, falling back to `envDir` (e.g. `MOONVANE_DIR`). */
export function dirFromArgv(argv: readonly string[], envDir?: string | null): string | null {
  let found: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--") break;
    const flag = readDirFlag(argv, i);
    if (!flag) continue;
    if (flag.value !== "") found = flag.value;
    i += flag.step;
  }
  return found ?? (envDir && envDir.length > 0 ? envDir : null);
}

function scanOwnArgs(own: readonly string[]): { rawDir: string | null; flags: string[] } {
  let rawDir: string | null = null;
  const flags: string[] = [];
  for (let i = 0; i < own.length; i++) {
    const arg = own[i] ?? "";
    const flag = readDirFlag(own, i);
    if (flag) {
      if (flag.value === "") throw new Error("--dir requires a folder path.");
      rawDir = flag.value;
      i += flag.step;
      continue;
    }
    if (arg.startsWith("-")) {
      flags.push(arg);
      continue;
    }
    if (rawDir !== null) throw new Error(`Unexpected argument "${arg}". Pass at most one folder.`);
    rawDir = arg;
  }
  return { rawDir, flags };
}

/**
 * Parses `moonvane [folder] [-- <session args...>]` against `cwd`, validating that any folder exists and is a directory,
 * and returning its canonical real path alongside forwarded arguments.
 */
export function parseCliArgs(argv: readonly string[], cwd: string): ParsedCliArgs {
  const split = argv.indexOf("--");
  const own = split === -1 ? argv : argv.slice(0, split);
  const passthrough = split === -1 ? [] : argv.slice(split);
  if (own.includes("-h") || own.includes("--help")) return { help: true, dir: null, extra: [] };
  const { rawDir, flags } = scanOwnArgs(own);
  return {
    help: false,
    dir: rawDir === null ? null : resolveDirectory(rawDir, cwd),
    extra: [...flags, ...passthrough],
  };
}

function macAppCommand(
  home: string,
  appArgs: readonly string[],
  exists: (path: string) => boolean,
): LaunchCommand | null {
  for (const bundle of [join("/Applications", "MoonVane.app"), join(home, "Applications", "MoonVane.app")]) {
    const binary = join(bundle, "Contents", "MacOS", "MoonVane");
    if (exists(binary)) return { command: binary, args: [...appArgs] };
    if (exists(bundle)) {
      return {
        command: "open",
        args: ["-a", bundle, ...(appArgs.length > 0 ? ["--args", ...appArgs] : [])],
      };
    }
  }
  return null;
}

/**
 * Resolves the executable and arguments to launch MoonVane: an installed macOS `MoonVane.app` (binary directly so
 * `--dir` reaches a running instance via `second-instance`, or `open -a` if only the bundle is present), else the
 * local Electron binary in the checkout.
 */
export function launchCommand(opts: LaunchOptions): LaunchCommand {
  const exists = opts.exists ?? existsSync;
  const appArgs = [...(opts.dir ? ["--dir", opts.dir] : []), ...opts.extra];
  if (opts.platform === "darwin") {
    const mac = macAppCommand(opts.home, appArgs, exists);
    if (mac) return mac;
  }
  const electronBin = join(opts.packageRoot, "node_modules", ".bin", "electron");
  if (exists(electronBin)) {
    return { command: electronBin, args: [opts.packageRoot, ...appArgs] };
  }
  throw new Error(
    "Could not find MoonVane.app or a local Electron binary. Install MoonVane or run npm ci in the repository.",
  );
}
