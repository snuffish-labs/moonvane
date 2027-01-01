// What a server gets from the setup: the service's user, the program, and the service with its sockets. It runs as
// root, which `asRoot` sees to.

import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import { isObject } from "@moonvane/core/json-file";
import { PHONE_PORT } from "../main/phone/phone-link.js";
import { Tailscale, type TailscaleState } from "../main/phone/tailscale.js";

/** Runs the sessions. It has no admin rights, and isn't who you sign in as (decision 2871). */
export const SERVICE_USER = "moonvane";
export const SERVICE_HOME = "/var/lib/moonvane";
/** Where the sessions find their tools, and so where a sign-in has to look for the same ones. */
const SERVICE_PATH = `${SERVICE_HOME}/.local/bin:/usr/local/bin:/usr/bin:/bin`;
export const PROGRAM = "/opt/moonvane";
const LINK = "/usr/local/bin/moonvane";
const SOCKET_UNIT = "/etc/systemd/system/moonvane.socket";
const SERVICE_UNIT = "/etc/systemd/system/moonvane.service";

/** Groups whose members can become root, so a session's commands could too. */
const ADMINS = ["root", "sudo", "wheel", "admin", "docker", "lxd", "incus-admin", "libvirt", "disk"];

// The host takes the sockets in this order (`serviceOf`). The last is the phones': systemd has the port from the start and
// for good, so a session can't take it and get what a phone sends.
const socketUnit = (owner: string) => `[Unit]
Description=The way to MoonVane's sessions

[Socket]
ListenStream=/run/moonvane/line
ListenStream=/run/moonvane/command
ListenStream=127.0.0.1:${PHONE_PORT}
SocketUser=${owner}
SocketMode=0600
RemoveOnStop=yes

[Install]
WantedBy=sockets.target
`;

// Mixed: the host stops its sessions itself. An ordinary stop lets it, and what is left after 30 s is ended. A command
// that takes too much memory ends alone, and not the host with every session.
const serviceUnit = `[Unit]
Description=MoonVane's sessions
Requires=moonvane.socket
After=moonvane.socket network-online.target
Wants=network-online.target

[Service]
ExecStart=${PROGRAM}/bin/moonvane --remote-control serve
User=${SERVICE_USER}
WorkingDirectory=${SERVICE_HOME}
StateDirectory=moonvane
StateDirectoryMode=0700
Environment=PATH=${SERVICE_PATH}
NoNewPrivileges=yes
KillMode=mixed
TimeoutStopSec=30
OOMPolicy=continue
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
`;

const run = (file: string, ...args: string[]) => execFileSync(file, args, { stdio: ["ignore", "ignore", "inherit"] });

/** Throws unless the service's user is one this made, or could have. */
function checkUser(): void {
  const row = readFileSync("/etc/passwd", "utf8")
    .split("\n")
    .find((line) => line.startsWith(`${SERVICE_USER}:`));
  const home = row?.split(":")[5];
  if (home !== SERVICE_HOME)
    throw new Error(`There is a user ${SERVICE_USER} already, for something else: its home is ${home}.`);
  const groups = execFileSync("id", ["-nG", SERVICE_USER], { encoding: "utf8" }).trim().split(" ");
  const admin = groups.find((group) => ADMINS.includes(group));
  if (admin)
    throw new Error(
      `The user ${SERVICE_USER} is in the group ${admin}, so a session could do anything on this server.`,
    );
}

/** Where the package lies that this runs from. */
function packageRoot(): string {
  const root = dirname(dirname(process.execPath));
  const file = join(root, "package.json");
  const said: unknown = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  if (!isObject(said) || said.name !== "moonvane-server")
    throw new Error("Only MoonVane's package for a server can be set up: moonvane-server from the newest release.");
  return root;
}

/** Makes the program in `dir` root's, and its Node one that nobody else can look into. */
function ownProgram(dir: string): void {
  run("chown", "-R", "root:root", dir);
  run("chmod", "-R", "u=rwX,go=rX", dir);
  // A program that its user may run but not read is one that Linux lets no other of that user's look into or change
  // while it runs: a session's command could else speak for the host.
  chmodSync(join(dir, "bin/node"), 0o711);
}

/** Who may use the server that is set up here; null when none is. */
function ownerBefore(): string | null {
  if (!existsSync(SOCKET_UNIT)) return null;
  return /^SocketUser=(.+)$/m.exec(readFileSync(SOCKET_UNIT, "utf8"))?.[1] ?? null;
}

/** Whether the phones' port is open for the server that is set up here already. */
const hasPhonesPort = (): boolean =>
  existsSync(SOCKET_UNIT) &&
  readFileSync(SOCKET_UNIT, "utf8").includes(`127.0.0.1:${PHONE_PORT}`) &&
  spawnSync("systemctl", ["is-active", "--quiet", "moonvane.socket"]).status === 0;

/** Throws when something has `port` on this computer. */
export const checkPort = (port: number): Promise<void> =>
  new Promise((resolve, reject) => {
    const tries = createServer();
    tries.once("error", (err: NodeJS.ErrnoException) =>
      reject(
        err.code === "EADDRINUSE"
          ? new Error(
              `Something uses 127.0.0.1:${port}, which the server needs for your phone. Stop it, and do this again. It can be MoonVane itself, with Settings › Phone on.`,
            )
          : err,
      ),
    );
    tries.listen(port, "127.0.0.1", () => tries.close(() => resolve()));
  });

/** Puts the package at `from` in its place at once, so that a stop halfway leaves the one before. */
function putProgram(from: string): void {
  const [next, before] = [`${PROGRAM}.next`, `${PROGRAM}.before`];
  for (const dir of [next, before]) rmSync(dir, { recursive: true, force: true });
  cpSync(from, next, { recursive: true, verbatimSymlinks: true });
  ownProgram(next);
  if (existsSync(PROGRAM)) renameSync(PROGRAM, before);
  renameSync(next, PROGRAM);
  rmSync(before, { recursive: true, force: true });
}

/**
 * Sets the server up for `who`, who signs in to it, or does so again with this package. It stays the server of whoever
 * it was set up for, also when root does it again.
 */
export async function install(who: string): Promise<void> {
  const owner = ownerBefore() ?? who;
  if (owner === SERVICE_USER) throw new Error(`Sign in as another user than ${SERVICE_USER}, which runs the sessions.`);
  const from = packageRoot();
  // Before anything changes: systemd opens all the sockets or none, so the sessions couldn't start either.
  if (!hasPhonesPort()) await checkPort(PHONE_PORT);
  if (spawnSync("id", [SERVICE_USER], { stdio: "ignore" }).status !== 0)
    run(
      "useradd",
      ...["--system", "--user-group", "--shell", "/bin/bash", "--home-dir", SERVICE_HOME, "--create-home"],
      SERVICE_USER,
    );
  checkUser();
  if (from === PROGRAM) ownProgram(PROGRAM);
  else putProgram(from);
  rmSync(LINK, { force: true });
  symlinkSync(`${PROGRAM}/bin/moonvane`, LINK);
  writeFileSync(SOCKET_UNIT, socketUnit(owner));
  writeFileSync(SERVICE_UNIT, serviceUnit);
  run("systemctl", "daemon-reload");
  // Stopped first: a socket that is open keeps the owner it has.
  run("systemctl", "stop", "moonvane.service", "moonvane.socket");
  run("systemctl", "enable", "--quiet", "--now", "moonvane.socket", "moonvane.service");
}

/** Takes the program and the service away. What the sessions made stays, in the service's home. */
export async function uninstall(): Promise<void> {
  await takePhonesAddress(new Tailscale());
  if (existsSync(SERVICE_UNIT)) run("systemctl", "disable", "--quiet", "--now", "moonvane.service", "moonvane.socket");
  for (const path of [SOCKET_UNIT, SERVICE_UNIT, LINK, PROGRAM]) rmSync(path, { recursive: true, force: true });
  run("systemctl", "daemon-reload");
}

/** Before the port is free: whoever has that next would get what the phones send. */
export async function takePhonesAddress(tailscale: {
  state: () => Promise<TailscaleState>;
  stop: (host: string, port: number) => Promise<void>;
}): Promise<void> {
  const now = await tailscale.state();
  // It keeps what it carries, and goes on with that once it runs again.
  if (now.state === "stopped")
    throw new Error(
      "Tailscale doesn't run, so it can't say whether it still brings your phone here. Nothing is removed yet. Start it with `sudo tailscale up`, or remove it, and do this again.",
    );
  if (now.state === "running") await tailscale.stop(now.host, PHONE_PORT);
}

const isRoot = () => process.getuid?.() === 0;

/** Who signs in to this server: whoever runs the command, also with sudo. */
export const ownerHere = (): string => (isRoot() && process.env.SUDO_USER) || userInfo().username;

/** Runs `command` here in the terminal, so that it can ask for a password. Throws when it fails. */
function inTerminal(command: readonly string[]): void {
  const [file = "", ...args] = command;
  // Not where you are: another user may not be allowed to look there.
  const { status, error } = spawnSync(file, args, { stdio: "inherit", cwd: "/" });
  if ((error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") throw new Error(`This server has no ${file}.`);
  if (error) throw error;
  if (status !== 0) throw new Error(`${file} didn't work, so this stops here.`);
}

export const asRoot = (...command: string[]) => inTerminal(isRoot() ? command : ["sudo", ...command]);

/** Has `sudo` go on without the password for a while longer, where it may. */
export const staysRoot = (): void => void (isRoot() || spawnSync("sudo", ["-n", "-v"], { stdio: "ignore" }));

/** Runs this command again as root, with `words`. */
export const selfAsRoot = (...words: string[]) =>
  asRoot(process.execPath, process.argv[1] ?? "", "--remote-control", ...words);

/**
 * Runs `command` as the user that runs the sessions, in its home. In a terminal of its own: the tools read settings that
 * a session can change, and what those run could else type into yours.
 */
export const asService = (...command: string[]) =>
  asRoot(
    "runuser",
    ...(process.stdin.isTTY ? ["--pty"] : []),
    ...["-u", SERVICE_USER, "--", "env", "-C", SERVICE_HOME, `HOME=${SERVICE_HOME}`, `PATH=${SERVICE_PATH}`],
    ...command,
  );
