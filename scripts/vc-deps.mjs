// Stages vc's production dependencies in vc-deps/ for packaging. In the workspace they are hoisted into the root
// node_modules with every dev tool, so the packaged app gets a clean install from the same lockfile instead.
// Needs @kladler/core built (`npm run vc:build` builds it).
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";

const out = "vc-deps";
rmSync(out, { recursive: true, force: true });
for (const dir of ["packages/vc", "packages/core"]) mkdirSync(`${out}/${dir}`, { recursive: true });
for (const file of [
  "package.json",
  "package-lock.json",
  ".npmrc",
  "packages/vc/package.json",
  "packages/core/package.json",
]) {
  copyFileSync(file, `${out}/${file}`);
}
execFileSync("npm", ["ci", "--omit=dev", "--workspace", "visual-companion"], { cwd: out, stdio: "inherit" });
// The install links @kladler/core to its workspace folder; the packaged vc gets the built package in its place.
const core = `${out}/node_modules/@kladler/core`;
rmSync(core, { recursive: true, force: true });
cpSync("packages/core/package.json", `${core}/package.json`);
cpSync("packages/core/dist", `${core}/dist`, { recursive: true });
