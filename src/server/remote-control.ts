// `moonvane --remote-control`: MoonVane's sessions on a server, in plain Node. No Electron import here.

import { PAGE_ORIGIN } from "../main/app/shell.js";

export const REMOTE_USAGE = [
  "Usage: moonvane --remote-control serve",
  "",
  "Runs MoonVane's sessions on a server. systemd starts it, as a service with a socket.",
].join("\n");

/** The first socket that systemd opened for a service. */
const FIRST = 3;

/** Where the service listens and keeps what is its own, as systemd says it. */
export function serviceOf(env: NodeJS.ProcessEnv, pid: number): { fd: number; folder: string } {
  if (env.LISTEN_PID !== String(pid) || env.LISTEN_FDS !== "1")
    throw new Error("systemd starts this, with a socket that the service's own user can't open.");
  if (!env.STATE_DIRECTORY) throw new Error("The service needs a StateDirectory.");
  return { fd: FIRST, folder: env.STATE_DIRECTORY };
}

export async function remoteControl(words: readonly string[]): Promise<void> {
  if (words.length !== 1 || words[0] !== "serve") throw new Error(REMOTE_USAGE);
  const { fd, folder } = serviceOf(process.env, process.pid);
  // They are for this process, and its sessions' commands would get them too.
  for (const name of ["LISTEN_PID", "LISTEN_FDS", "LISTEN_FDNAMES"]) delete process.env[name];
  const { serveOnServer } = await import("@moonvane/core/session-host");
  serveOnServer(fd, folder, PAGE_ORIGIN);
}
