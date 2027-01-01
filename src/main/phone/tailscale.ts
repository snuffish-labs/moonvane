// Tailscale on this computer, through its own command line (decision 1651): whether it runs, and the HTTPS address it
// gives the phone's port. MoonVane holds no Tailscale sign-in. No Electron import; tests fake the child process.

import { execFile } from "node:child_process";
import { isObject } from "@moonvane/core/json-file";

/** The command, also from a Dock launch, which has no shell PATH; the last is the App Store's. */
const CLI_PATHS = [
  "tailscale",
  "/usr/local/bin/tailscale",
  "/opt/homebrew/bin/tailscale",
  "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
];
const HTTPS_PORT = 443;
const TIMEOUT_MS = 20_000;
/** Where Tailscale has you turn on HTTPS for your devices; its command then waits until you did. */
const CONSENT = /https:\/\/login\.tailscale\.com\/\S+/;

/** Runs a command to its end and gives what it wrote, or stops it once it wrote `until` and gives that. */
export type Run = (file: string, args: string[], until?: RegExp) => Promise<string>;

const run: Run = (file, args, until) =>
  new Promise((resolve, reject) => {
    // Without the variable, the App Store's binary can open the app in place of answering.
    const env = { ...process.env, TAILSCALE_BE_CLI: "1" };
    const child = execFile(file, args, { timeout: TIMEOUT_MS, env }, (err, stdout, stderr) => {
      if (until?.test(stdout)) resolve(stdout);
      else if (err) reject(Object.assign(err, { stderr }));
      else resolve(stdout);
    });
    let written = "";
    child.stdout?.on("data", (chunk) => {
      written += String(chunk);
      // To the line's end, so an address that comes in two parts is whole.
      if (until?.test(written) && /\n\s*$/.test(written)) child.kill();
    });
  });

/** Whether Tailscale runs here, and this computer's name and address on it. */
export type TailscaleState = { state: "missing" } | { state: "stopped" } | { state: "running"; host: string };

/** What came of asking for the address. `consent`: HTTPS is off for your devices, and `url` turns it on. */
export type Served = { state: "works" } | { state: "consent"; url: string } | { state: "failed"; why: string };

const isMissing = (err: unknown) => isObject(err) && err.code === "ENOENT";

const whyOf = (err: unknown): string => {
  const said = isObject(err) && typeof err.stderr === "string" ? err.stderr.trim() : "";
  return said || (err instanceof Error ? err.message : String(err));
};

export class Tailscale {
  constructor(private runs: Run = run) {}

  async state(): Promise<TailscaleState> {
    let said: string;
    try {
      said = await this.cli(["status", "--json", "--peers=false"]);
    } catch (err) {
      if (isMissing(err)) return { state: "missing" };
      // Its background part isn't running, which the command says with a failure.
      return { state: "stopped" };
    }
    const status: unknown = JSON.parse(said);
    if (!isObject(status) || status.BackendState !== "Running") return { state: "stopped" };
    const name = isObject(status.Self) ? status.Self.DNSName : null;
    if (typeof name !== "string" || name === "") throw new Error("Tailscale didn't say this computer's address");
    return { state: "running", host: name.replace(/\.$/, "") };
  }

  /**
   * Where `https://<host>` goes now, as seen from `port`; `free` while it goes nowhere. Anyone on this computer may ask,
   * also who may not change it.
   */
  async looks(host: string, port: number): Promise<Served | { state: "free" }> {
    const { open, targets } = await this.carries(host);
    if (open)
      return { state: "failed", why: `Tailscale Funnel opens https://${host} to the whole internet. Turn it off.` };
    if (targets.some((to) => to !== targetOf(port)))
      return { state: "failed", why: `https://${host} already goes to ${targets.join(" and ")}.` };
    return { state: targets.length > 0 ? "works" : "free" };
  }

  /**
   * Has Tailscale carry `https://<host>` to `port` on this computer, for your own devices only. Leaves an address that
   * already goes somewhere else alone: what shares it would get the phone's cookie.
   */
  async serve(host: string, port: number): Promise<Served> {
    try {
      const now = await this.looks(host, port);
      // One of ours that is open to the internet; another's stays.
      if (now.state === "failed") await this.stop(host, port);
      if (now.state !== "free") return now;
      const said = await this.cli(carryTo(port), CONSENT);
      const url = CONSENT.exec(said)?.[0];
      if (url) return { state: "consent", url };
      const after = await this.carries(host);
      if (after.targets.join() !== targetOf(port))
        return { state: "failed", why: "Tailscale didn't take the address." };
      return { state: "works" };
    } catch (err) {
      return { state: "failed", why: whyOf(err) };
    }
  }

  /** Takes the address back, if it goes to `port`. */
  async stop(host: string, port: number): Promise<void> {
    const { targets } = await this.carries(host);
    if (targets.join() === targetOf(port)) await this.cli(["serve", "--yes", `--https=${HTTPS_PORT}`, "off"]);
  }

  /** Where `https://<host>` goes now, and whether it is open to the internet. */
  private async carries(host: string): Promise<{ targets: string[]; open: boolean }> {
    const said = await this.cli(["serve", "status", "--json"]);
    // null until something was served for the first time.
    const config: unknown = JSON.parse(said) ?? {};
    if (!isObject(config)) throw new Error("Tailscale didn't say what it serves");
    const at = `${host}:${HTTPS_PORT}`;
    const web = isObject(config.Web) ? config.Web[at] : undefined;
    const handlers = isObject(web) && isObject(web.Handlers) ? Object.entries(web.Handlers) : [];
    const targets = handlers.map(([mount, to]) => {
      const proxy = isObject(to) && typeof to.Proxy === "string" ? to.Proxy : "something else";
      return mount === "/" ? proxy : `${proxy} (${mount})`;
    });
    // A port that is forwarded as it is has no handlers.
    const tcp = isObject(config.TCP) ? config.TCP[String(HTTPS_PORT)] : undefined;
    if (isObject(tcp) && typeof tcp.TCPForward === "string") targets.push(tcp.TCPForward);
    return { targets, open: isObject(config.AllowFunnel) && config.AllowFunnel[at] === true };
  }

  private async cli(args: string[], until?: RegExp): Promise<string> {
    let missing: unknown;
    for (const file of CLI_PATHS) {
      try {
        return await this.runs(file, args, until);
      } catch (err) {
        if (!isMissing(err)) throw err;
        missing = err;
      }
    }
    throw missing;
  }
}

/** What has Tailscale carry this computer's address to `port`, after `tailscale`. */
export const carryTo = (port: number): string[] => ["serve", "--bg", "--yes", `--https=${HTTPS_PORT}`, targetOf(port)];

const targetOf = (port: number) => `http://127.0.0.1:${port}`;
