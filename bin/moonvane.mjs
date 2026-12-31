#!/usr/bin/env node
// `moonvane [folder]` CLI launcher (MM6c): resolves a folder against cwd and opens MoonVane there.

import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CLI_USAGE, launchCommand, parseCliArgs } from "../dist/main/app/cli-launch.js";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

try {
  const [first, ...words] = process.argv.slice(2);
  if (first === "--remote-control") {
    // Its own process from here on, and not the app's: a server has no Electron.
    const { remoteControl } = await import("../dist/server/remote-control.js");
    await remoteControl(words);
  } else openApp();
} catch (err) {
  process.stderr.write(`moonvane: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}

function openApp() {
  const parsed = parseCliArgs(process.argv.slice(2), process.cwd());
  if (parsed.help) {
    process.stdout.write(`${CLI_USAGE}\n`);
    process.exit(0);
  }
  const { command, args } = launchCommand({
    dir: parsed.dir,
    extra: parsed.extra,
    platform: process.platform,
    home: homedir(),
    packageRoot,
  });
  const child = spawn(command, args, {
    cwd: parsed.dir ?? process.cwd(),
    detached: true,
    stdio: "ignore",
  });
  child.on("error", (err) => {
    process.stderr.write(`moonvane: failed to launch ${command}: ${err.message}\n`);
    process.exit(1);
  });
  child.unref();
}
