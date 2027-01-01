// Packs MoonVane for a server (decision 2869): `moonvane --remote-control` with the Node it runs on and no Electron, as
// release/moonvane-server-<version>-linux-<arch>.tar.gz. On non-Linux (such as macOS), bundles the command and phone
// page locally, then runs the Linux-only steps (core-deps, Node, tar) inside Docker (`node:22-bookworm`, linux/amd64)
// so host node_modules stays untouched.
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const finish = process.argv.includes("--finish");
const withDeps = process.argv.includes("--with-deps");
const out = "release/moonvane-server";

if (finish && process.platform !== "linux") {
  throw new Error("The server's package can only be finished on Linux, which it is for.");
}

if (!finish) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(`${out}/bin`, { recursive: true });

  // Dynamic import so --finish inside a Linux container doesn't load host-platform native bindings from node_modules.
  const { build } = await import("vite");
  // Bundled, since what the command takes from main would bring half of the app along. Core stays as it is: it finds its
  // own files, and Claude Code, by where it lies.
  await build({
    configFile: false,
    logLevel: "warn",
    ssr: { noExternal: true },
    build: { ssr: "bin/moonvane.mjs", outDir: `${out}/dist`, rolldownOptions: { external: /^@moonvane\/core/ } },
  });
  // The phones' page, out of the build it shares with the window: each file that it names, or that one of those names.
  const built = readdirSync("dist/renderer/assets").filter((name) => name.includes("."));
  const pages = new Set(["phone.html", "phone.webmanifest", "phone-icon.png", "phone-push.js"]);
  for (const file of pages) {
    const text = readFileSync(`dist/renderer/${file}`, "latin1");
    for (const name of built) if (text.includes(name)) pages.add(`assets/${name}`);
    cpSync(`dist/renderer/${file}`, `${out}/dist/renderer/${file}`);
  }
}

if (process.platform !== "linux") {
  const args = [
    "run",
    "--rm",
    "--platform",
    "linux/amd64",
    "-v",
    `${process.cwd()}:/work`,
    "-w",
    "/work",
    ...(process.env.VERSION ? ["-e", `VERSION=${process.env.VERSION}`] : []),
    "node:22-bookworm",
    "node",
    "scripts/server-package.mjs",
    "--finish",
  ];
  try {
    execFileSync("docker", args, { stdio: "inherit" });
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") {
      throw new Error("Docker is needed to package the Linux server on non-Linux, and was not found on PATH.");
    }
    throw err;
  }
} else {
  if (finish || withDeps) {
    execFileSync(process.execPath, ["scripts/core-deps.mjs"], { stdio: "inherit" });
  }

  const app = JSON.parse(readFileSync("package.json", "utf8"));
  const version = process.env.VERSION || app.version;

  // The Agent SDK installs Claude Code for glibc and musl. The Node beside it needs glibc, so the other could never run.
  cpSync("core-deps/node_modules", `${out}/node_modules`, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (from) => !/claude-agent-sdk-linux-\w+-musl/.test(from),
  });

  copyFileSync(process.execPath, `${out}/bin/node`);
  copyFileSync(join(dirname(process.execPath), "../LICENSE"), `${out}/bin/node.LICENSE`);
  // Through a link too, such as one in /usr/local/bin. The sessions run the Claude Code that core was tested with, and which
  // a newer MoonVane brings a newer one of.
  writeFileSync(
    `${out}/bin/moonvane`,
    `#!/bin/sh
if [ "$1" != --remote-control ]; then
  echo "moonvane: This is MoonVane for a server, which has no window. Use moonvane --remote-control." >&2
  exit 1
fi
bin=$(dirname "$(readlink -f "$0")")
: "\${MOONVANE_CLAUDE:=$bin/../node_modules/@anthropic-ai/claude-agent-sdk-linux-${process.arch}/claude}"
export MOONVANE_CLAUDE
exec "$bin/node" "$bin/../dist/moonvane.js" "$@"
`,
  );
  chmodSync(`${out}/bin/moonvane`, 0o755);
  writeFileSync(
    `${out}/package.json`,
    `${JSON.stringify({ name: "moonvane-server", version, type: "module" }, null, 2)}\n`,
  );

  const file = `release/moonvane-server-${version}-linux-${process.arch}.tar.gz`;
  // Root's, whoever built it: the user who unpacks it as root would else leave it to whoever has that number.
  execFileSync("tar", ["--owner=0", "--group=0", "-czf", file, "-C", "release", "moonvane-server"], {
    stdio: "inherit",
  });
  process.stdout.write(`${file}\n`);
}
