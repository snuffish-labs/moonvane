// Claude Code PostToolUse hook: formats a file an agent just edited, so formatting never reaches review.
// Lint errors are left for the Stop hook, which shows them to the agent.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..", "..");
const input = JSON.parse(readFileSync(0, "utf8"));
const file = input.tool_input?.file_path;
const rel = typeof file === "string" ? relative(root, resolve(file)) : "";
// packages/vc isn't under Biome yet (AGENTS.md).
if (rel && !rel.startsWith("..") && !rel.startsWith("packages/vc/") && /\.(ts|tsx|js|mjs|json|css)$/.test(rel)) {
  try {
    execFileSync("npx", ["biome", "check", "--write", "--no-errors-on-unmatched", rel], { cwd: root, stdio: "ignore" });
  } catch {
    // Unfixable lint findings: the Stop hook reports them with their messages.
  }
}
