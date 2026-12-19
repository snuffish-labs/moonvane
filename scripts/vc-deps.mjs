// Stages vc's production dependencies in vc-deps/ for packaging. In the workspace they are hoisted into the root
// node_modules with every dev tool, so the packaged app gets a clean install from the same lockfile instead.
// Needs @kladler/core built (`npm run vc:build` builds it).
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";

const out = "vc-deps";
rmSync(out, { recursive: true, force: true });
for (const dir of ["packages/vc", "packages/core", "packages/dsl"]) mkdirSync(`${out}/${dir}`, { recursive: true });
for (const file of [
  "package.json",
  "package-lock.json",
  ".npmrc",
  "packages/vc/package.json",
  "packages/core/package.json",
  "packages/dsl/package.json",
]) {
  copyFileSync(file, `${out}/${file}`);
}
execFileSync("npm", ["ci", "--omit=dev", "--workspace", "visual-companion"], { cwd: out, stdio: "inherit" });
// The install links workspace packages to their workspace folders; packaged vc gets their built output instead.
for (const pkg of ["core", "dsl"]) {
  const dest = `${out}/node_modules/@kladler/${pkg}`;
  rmSync(dest, { recursive: true, force: true });
  cpSync(`packages/${pkg}/package.json`, `${dest}/package.json`);
  cpSync(`packages/${pkg}/dist`, `${dest}/dist`, { recursive: true });
}
