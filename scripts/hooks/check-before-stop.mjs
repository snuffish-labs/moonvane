// Claude Code Stop hook: an agent can't end its turn while MoonVane's typecheck or lint fails on its changes.
// Exit 2 hands the output back to the agent to fix; a second stop in a row is let through to avoid a loop.
import { execFileSync, execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..", "..");
const input = JSON.parse(readFileSync(0, "utf8"));
if (input.stop_hook_active) process.exit(0);

const changed = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" })
  .split("\n")
  .map((line) => line.slice(3))
  .filter(Boolean);
if (changed.length === 0) process.exit(0);

try {
  // Biome's warnings alone can pass execSync's 1 MB default, and an overflow throws as if lint had failed (issue 2140).
  execSync("npm run typecheck --silent && npm run lint --silent", {
    cwd: root,
    stdio: "pipe",
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
} catch (e) {
  process.stderr.write(
    `npm run typecheck and lint fail on your changes. Fix them before you stop:\n${e.stdout ?? ""}${e.stderr ?? ""}`,
  );
  process.exit(2);
}
