// Builds the small program that tells what processes use on macOS (src/native/mac-processes.c), with the compiler that
// comes with git there. Other systems don't need it. The build and the tests on a Mac both run this.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

export const MAC_PROCESSES = join(import.meta.dirname, "..", "dist", "native", "mac-processes");

if (process.platform === "darwin") {
  mkdirSync(dirname(MAC_PROCESSES), { recursive: true });
  const source = join(import.meta.dirname, "..", "src", "native", "mac-processes.c");
  const flags = ["-O2", "-Wall", "-Wextra", "-Werror", "-mmacosx-version-min=12.0"];
  execFileSync("cc", [...flags, "-o", MAC_PROCESSES, source], { stdio: "inherit" });
}
