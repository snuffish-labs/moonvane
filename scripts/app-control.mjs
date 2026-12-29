// Builds MoonVane App Control, the Mac app that sees and uses other apps (native/app-control), for `npm run package`.
// Only a Mac can, and only a Mac's package has it.

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const source = resolve(import.meta.dirname, "..", "native", "app-control");
const out = resolve(import.meta.dirname, "..", "app-control");
rmSync(out, { recursive: true, force: true });
if (process.platform === "darwin") {
  const app = join(out, "MoonVane App Control.app");
  const contents = join(app, "Contents");
  mkdirSync(join(contents, "MacOS"), { recursive: true });
  cpSync(join(source, "Info.plist"), join(contents, "Info.plist"));
  const run = (command, args) => execFileSync(command, args, { cwd: source, stdio: "inherit" });
  const target = `${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-macos14.0`;
  // A path in the binary would make each checkout's another, and macOS ask for its permissions again.
  const same = ["-file-prefix-map", `${source}=.`, "-gnone"];
  run("swiftc", [
    "-O",
    "-swift-version",
    "5",
    "-target",
    target,
    ...same,
    "-o",
    join(contents, "MacOS", "app-control"),
    "main.swift",
  ]);
  // Ad hoc without a requirement of its own: macOS then ties the permissions to exactly this build.
  run("codesign", ["--force", "--sign", "-", app]);
  run("codesign", ["--verify", "--strict", app]);
}
