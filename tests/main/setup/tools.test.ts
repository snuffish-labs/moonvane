import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findTools, openSignIn, signInScript } from "../../../src/main/setup/tools.js";

/** A computer with these files on it. */
const computer = (...files: string[]) => ({
  env: { PATH: "/usr/bin" },
  home: "/home/sam",
  exists: (path: string) => files.includes(path),
});

describe("findTools", () => {
  it("finds nothing on a new computer", () => {
    expect(findTools(computer())).toEqual({ claude: null, gh: null, az: null });
  });

  it("finds Claude Code where its installer puts it, and the others on the PATH or in Homebrew's folder", () => {
    expect(findTools(computer("/home/sam/.local/bin/claude", "/opt/homebrew/bin/gh", "/usr/bin/az"))).toEqual({
      claude: "/home/sam/.local/bin/claude",
      gh: "/opt/homebrew/bin/gh",
      az: "az",
    });
  });
});

describe("openSignIn", () => {
  let temp: string;
  beforeEach(() => {
    temp = mkdtempSync(join(tmpdir(), "sign-in-"));
  });
  afterEach(() => rmSync(temp, { recursive: true, force: true }));

  const missing = () => Promise.reject(Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }));
  const all = computer("/home/sam/.local/bin/claude", "/usr/bin/gh");

  it("opens Terminal on macOS with a script only the user can read", async () => {
    const start = vi.fn(async (_file: string, _args: string[]) => undefined);
    await openSignIn("claude", { ...all, platform: "darwin", temp, start });
    const [file, args] = start.mock.calls[0] ?? [];
    expect(file).toBe("/usr/bin/open");
    expect(args?.slice(0, 2)).toEqual(["-a", "Terminal"]);
    const script = args?.[2] ?? "";
    expect(readFileSync(script, "utf8")).toContain("'/home/sam/.local/bin/claude' setup-token\n");
    expect(statSync(script).mode & 0o777).toBe(0o700);
  });

  it("tries the terminals of Linux in turn, and says so when there is none", async () => {
    const start = vi.fn((file: string, _args: string[]) => (file === "konsole" ? Promise.resolve() : missing()));
    await openSignIn("gh", { ...all, platform: "linux", temp, start });
    expect(start.mock.calls.map(([file]) => file)).toEqual(["x-terminal-emulator", "gnome-terminal", "konsole"]);
    await expect(openSignIn("gh", { ...all, platform: "linux", temp, start: missing })).rejects.toThrow(
      "MoonVane can't find a terminal to open. Copy the command and run it in yours.",
    );
  });

  it("runs nothing for a tool that isn't there, or that isn't one of the three", async () => {
    const start = vi.fn(async () => undefined);
    const deps = { ...all, platform: "darwin" as const, temp, start };
    await expect(openSignIn("az", deps)).rejects.toThrow("MoonVane can't find az on this computer.");
    await expect(openSignIn("gh; rm -rf ~", deps)).rejects.toThrow("no tool MoonVane signs in with");
    await expect(openSignIn("constructor", deps)).rejects.toThrow("no tool MoonVane signs in with");
    expect(start).not.toHaveBeenCalled();
  });

  it("runs a tool in a folder with spaces and quotes in its name, and waits for Enter", () => {
    const dir = join(temp, "Sam's $(tools)");
    mkdirSync(dir);
    const tool = join(dir, "gh");
    writeFileSync(tool, '#!/bin/sh\necho "ran $*"\n');
    chmodSync(tool, 0o755);
    const said = execFileSync("/bin/sh", ["-c", signInScript("gh", tool)], { input: "\n", encoding: "utf8" });
    expect(said).toContain("ran auth login\n");
    expect(said).toContain("Press Enter to close this.");
  });
});
