// Stages vc's production dependencies in vc-deps/ for packaging. In the workspace they are hoisted into the root
// node_modules with every dev tool, so the packaged app gets a clean install from the same lockfile instead.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";

const out = "vc-deps";
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/packages/vc`, { recursive: true });
for (const file of ["package.json", "package-lock.json", ".npmrc"]) copyFileSync(file, `${out}/${file}`);
copyFileSync("packages/vc/package.json", `${out}/packages/vc/package.json`);
execFileSync("npm", ["ci", "--omit=dev", "--workspace", "visual-companion"], { cwd: out, stdio: "inherit" });
