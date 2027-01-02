// The words that set a server up and look after it. They run as whoever signs in to it, and ask for a password where
// root or the service's user has to do something.

import { existsSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { agyPath } from "@moonvane/core/antigravity-env";
import type { ProviderId } from "@moonvane/core/protocol";
import type { Account, ServerAccounts, ServerStatus, SignIn } from "@moonvane/core/server-control";
import { PHONE_PORT } from "../main/phone/phone-link.js";
import { carryTo, Tailscale } from "../main/phone/tailscale.js";
import { asRoot, asService, ownerHere, PROGRAM, SERVICE_HOME, SERVICE_USER, selfAsRoot, staysRoot } from "./install.js";
import { fromGitHub, type Get, newestPackage, versionHere, withPackage } from "./update.js";
import { askPhones, askServer, count, NotRunning, pairText } from "./words.js";

const THIS = "moonvane --remote-control";
/** Room for a few repositories with what their builds make. */
const ROOM_GB = 5;
/** How long the service gets to start on a slow server. */
const STARTS_MS = 15_000;
/** How often an update looks at the sessions it waits for. */
const LOOKS_MS = 3_000;
const MINUTE_MS = 60_000;

/**
 * One line of `check`. A part that is wrong stops sessions from working; one that is left out may be meant so. `word`: what
 * mends it, or does it again.
 */
export type Part = { name: string; state: "right" | "wrong" | "out"; says: string; word?: string };

/** Whether this computer can be a server at all. */
export const canServe = () => process.platform === "linux" && existsSync("/run/systemd/system");

/** What a server needs before anything is put on it. */
function serverPart(): Part {
  const wrong = (says: string): Part => ({ name: "This server", state: "wrong", says });
  if (!canServe()) return wrong("It needs Linux with systemd.");
  if (!["/usr/bin/git", "/usr/local/bin/git", "/bin/git"].some(existsSync))
    return wrong("It has no git. Install it first.");
  const { bavail, bsize } = statfsSync(existsSync(SERVICE_HOME) ? SERVICE_HOME : "/var/lib");
  const free = Math.floor((bavail * bsize) / 1e9);
  if (free < ROOM_GB)
    return wrong(`Only ${free} GB is free where the sessions work. Make room for at least ${ROOM_GB}.`);
  return { name: "This server", state: "right", says: `systemd, git and ${free} GB free` };
}

/** What each is called, and the tool that signs in to it. */
const SIGN_INS: Record<SignIn, { name: string; tool: string }> = {
  claude: { name: "Claude", tool: "claude" },
  antigravity: { name: "Antigravity", tool: "agy" },
  github: { name: "GitHub", tool: "gh" },
  azure: { name: "Azure DevOps", tool: "az" },
};

function accountPart(which: SignIn, account: Account, required: boolean): Part {
  const { name, tool } = SIGN_INS[which];
  const word = `sign-in ${which}`;
  if (account.state === "in") {
    const says =
      account.as === null
        ? "Signed in"
        : which === "antigravity"
          ? `Signed in via ${account.as}`
          : `Signed in as ${account.as}`;
    return { name, state: "right", says, word };
  }
  const state = required ? "wrong" : "out";
  if (account.state === "failed") return { name, state, says: `Can't tell. ${account.why}` };
  if (account.state === "missing") return { name, state, says: `${tool} isn't installed` };
  return { name, state, says: "Not signed in", word };
}

function commitsPart(account: Account): Part {
  const name = "Commits";
  const word = "commits-as <name> <email>";
  if (account.state === "in") return { name, state: "right", says: `Made as ${account.as}`, word };
  if (account.state === "failed") return { name, state: "wrong", says: `Can't tell. ${account.why}` };
  return { name, state: "wrong", says: "git doesn't know who makes them", word };
}

/** It works on those it comes with. */
function limitsPart({ limits, limitsChosen }: ServerStatus): Part {
  const many = limits.atOnce === null ? "Any number" : `${limits.atOnce}`;
  const without = limits.hours === null ? "as long as it takes" : count(limits.hours, "hour");
  const says = `${many} at the same time, ${without} without you`;
  return {
    ...{ name: "Limits", word: "limits at-once <how many>" },
    ...(limitsChosen ? { state: "right", says } : { state: "out", says: `Not chosen, so ${says}` }),
  };
}

/** A server works without one. */
function phonePart(phones: number): Part {
  const says = phones === 0 ? "None is paired" : `${count(phones, "is", "are")} paired`;
  return { name: "Your iPhone", state: phones > 0 ? "right" : "out", says, word: "pair" };
}

export const MARK = { right: "✓", wrong: "✗", out: "–" };

export function partsText(parts: readonly Part[]): string {
  const wide = Math.max(...parts.map(({ name }) => name.length));
  const mends = ({ state, word }: Part) => (state === "right" || !word ? "" : `. \`${THIS} ${word}\` does it`);
  return parts.map((one) => `${MARK[one.state]} ${one.name.padEnd(wide)}  ${one.says}${mends(one)}`).join("\n");
}

export const accountParts = (
  { claude, antigravity, github, azure, commits }: ServerAccounts,
  defaultProvider: ProviderId = "claude",
): Part[] => {
  // The default provider is required; when neither is signed in, the default one reports what is missing.
  const claudeRequired = defaultProvider === "claude";
  const agyRequired = defaultProvider === "antigravity";
  return [
    accountPart("claude", claude, claudeRequired),
    accountPart("antigravity", antigravity, agyRequired),
    accountPart("github", github, false),
    accountPart("azure", azure, false),
    commitsPart(commits),
  ];
};

/** Every part of the server, and whether all that sessions need is right. */
export async function partsOf(socket: string): Promise<Part[]> {
  const server = serverPart();
  const running = await Promise.all([
    askServer({ word: "accounts" }, socket),
    askPhones({ word: "phones" }, socket),
  ]).catch((err: Error) => err);
  if (running instanceof Error) return [server, { name: "MoonVane", state: "wrong", says: running.message }];
  const [{ accounts, status }, { phones }] = running;
  if (!accounts) return [server, { name: "MoonVane", state: "wrong", says: "It gave no answer." }];
  const runs: Part = { name: "MoonVane", state: "right", says: "Runs, and starts with the server" };
  return [
    server,
    runs,
    ...accountParts(accounts, status.defaultProvider),
    limitsPart(status),
    phonePart(phones.length),
  ];
}

/** Prints how each part is. Exits with 1 when something is wrong, for a script. */
export async function check(socket: string): Promise<void> {
  const parts = await partsOf(socket);
  process.stdout.write(`${partsText(parts)}\n`);
  if (parts.some(({ state }) => state === "wrong")) process.exitCode = 1;
}

/** The server's sessions; null when it doesn't run. */
async function statusNow(socket: string): Promise<ServerStatus | null> {
  try {
    return (await askServer({ word: "status" }, socket)).status;
  } catch (err) {
    if (err instanceof NotRunning) return null;
    throw err;
  }
}

/** Throws when a start of the service would take something from a session: a question, or with `turns` Claude's work. */
export function refusesCut({ sessions }: ServerStatus, turns: boolean): void {
  const waits = sessions.find(({ state }) => state === "needs-you");
  if (waits)
    throw new Error(
      `"${waits.name}" waits for your answer, and would lose its question. Answer it first, or stop it with \`${THIS} stop ${waits.id}\`.`,
    );
  const works = sessions.filter(({ state }) => state === "working").length;
  if (turns && works > 0)
    throw new Error(`${count(works, "session")} would be cut off. \`${THIS} pause\` stops Claude there first.`);
}

/** Puts MoonVane on this server, or does so again, and says what is left to do. */
export async function setUp(socket: string): Promise<void> {
  const server = serverPart();
  if (server.state === "wrong") throw new Error(server.says);
  const now = await statusNow(socket);
  if (now) refusesCut(now, true);
  process.stdout.write(
    `Root makes the user ${SERVICE_USER}, which runs the sessions, and a service that starts with the server.\n`,
  );
  selfAsRoot("install", ownerHere());
  await runs(socket);
  await check(socket);
}

/** Resolves once the service answers after a start. */
async function runs(socket: string): Promise<void> {
  for (const until = Date.now() + STARTS_MS; ; await wait(200)) {
    if (await statusNow(socket)) return;
    if (Date.now() > until) throw new Error(`MoonVane's service doesn't start. \`${THIS} logs\` says why.`);
  }
}

/** Resolves once no session works. Nothing new begins meanwhile, and for a moment after. */
export async function haveFinished(socket: string, looksMs = LOOKS_MS): Promise<void> {
  for (let isSaid = false; ; await wait(looksMs)) {
    const { status } = await askServer({ word: "hold" }, socket);
    refusesCut(status, false);
    const works = status.sessions.filter(({ state }) => state === "working").length;
    if (works === 0) return;
    if (!isSaid)
      process.stdout.write(
        `${count(works, "session works", "sessions work")}. The update waits until that is done, and nothing new begins.\n` +
          `⌃C leaves the server as it is. \`${THIS} update --now\` stops Claude for it instead.\n`,
      );
    isSaid = true;
  }
}

/** Waits for the sessions that work, for as long as that takes. */
async function finishes(socket: string): Promise<void> {
  // A host that doesn't run has none, and may need just this release.
  if (!(await statusNow(socket))) return;
  // The password was asked for before, and nobody may be there to type it again.
  const stays = setInterval(staysRoot, MINUTE_MS);
  await haveFinished(socket).finally(() => clearInterval(stays));
}

/**
 * Puts the newest release in this one's place. The service starts again for that, so the sessions that work finish
 * first. With `--now` they are stopped, and go on after.
 */
export async function update(now: string | undefined, socket: string, get: Get = fromGitHub): Promise<void> {
  if (now !== undefined && now !== "--now") throw new Error(`\`update\` takes --now, not ${now}.`);
  const [mine, newest] = [versionHere(), await newestPackage(get)];
  if (newest.version === mine) {
    process.stdout.write(`${mine} is the newest.\n`);
    return;
  }
  const before = await statusNow(socket);
  if (before) refusesCut(before, false);
  // Before anything waits or stops for it: nobody may be there to type the password later.
  asRoot("true");
  process.stdout.write(`Getting ${newest.version}. This server has ${mine}.\n`);
  const isTime = async () => (now ? undefined : finishes(socket));
  await withPackage(newest, get, isTime, async (folder) => {
    const status = await statusNow(socket);
    if (status) refusesCut(status, false);
    const pauses = status !== null && !status.paused;
    if (pauses) await askServer({ word: "pause" }, socket);
    try {
      asRoot(join(folder, "bin/node"), join(folder, "dist/moonvane.js"), "--remote-control", "install", ownerHere());
      await runs(socket);
    } catch (err) {
      // The one before may run on. When none does, why that is says more than that it can't resume.
      if (pauses)
        await askServer({ word: "resume" }, socket).catch(() => {
          process.stderr.write(`The sessions are still paused. \`${THIS} resume\` has them go on.\n`);
        });
      throw err;
    }
    if (pauses) await askServer({ word: "resume" }, socket);
  });
  process.stdout.write(`This server has ${newest.version} now.\n`);
}

const SIGNS_IN: Record<SignIn, string[]> = {
  claude: [],
  antigravity: [],
  github: ["gh", "auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"],
  // A server has no browser to open.
  azure: ["az", "login", "--use-device-code"],
};

/** Gives git a token of who `az` is signed in as. The number is Azure DevOps's own, the same for everyone. */
const AZURE_TOKEN =
  '!f() { [ "$1" = get ] && echo username=az && echo "password=$(az account get-access-token --resource 499b84ac-1321-427f-aa17-267ca6975798 --query accessToken --output tsv)"; }; f';

/** The Claude Code the service itself runs: the unpack folder may be inside a home that `moonvane` can't read. */
export function claudeForSignIn(program = PROGRAM, env: NodeJS.ProcessEnv = process.env): string {
  const installed = join(program, `node_modules/@anthropic-ai/claude-agent-sdk-linux-${process.arch}/claude`);
  return existsSync(installed) ? installed : (env.MOONVANE_CLAUDE ?? "claude");
}

/** The Antigravity CLI the service user runs. */
export function agyForSignIn(env: NodeJS.ProcessEnv = process.env): string {
  return env.MOONVANE_AGY?.trim() || agyPath({ env, home: SERVICE_HOME, exists: existsSync });
}

/** Signs the service's user in, here in the terminal. MoonVane sees neither the password nor what comes back. */
export async function signIn(which: string, socket: string): Promise<void> {
  if (!Object.hasOwn(SIGN_INS, which))
    throw new Error(`It signs in to ${Object.keys(SIGN_INS).join(", ")}, not to ${which}.`);
  const cmd =
    which === "claude"
      ? [claudeForSignIn(), "auth", "login"]
      : which === "antigravity"
        ? [agyForSignIn(), "login", "--no-browser"]
        : SIGNS_IN[which as SignIn];
  asService(...cmd);
  // Else git asks for a password that nobody is there to type.
  if (which === "github") asService("gh", "auth", "setup-git");
  if (which === "azure") asService("git", "config", "--global", "credential.https://dev.azure.com.helper", AZURE_TOKEN);
  await check(socket);
}

/** Gives the server an address that your phone reaches, when it has none yet, and shows a code that lets one phone in. */
export async function pair(
  socket: string,
  tailscale: Pick<Tailscale, "state" | "looks"> = new Tailscale(),
): Promise<void> {
  // Before anything is asked of Tailscale: a server that doesn't run can't let a phone in.
  await askServer({ word: "phones" }, socket);
  const now = await tailscale.state();
  if (now.state === "missing")
    throw new Error(
      "Your iPhone comes over Tailscale, which isn't on this server. Install it from https://tailscale.com/download/linux.",
    );
  if (now.state === "stopped")
    throw new Error("Tailscale isn't signed in on this server. `sudo tailscale up` does that.");
  const goes = await tailscale.looks(now.host, PHONE_PORT);
  if (goes.state === "failed") throw new Error(goes.why);
  if (goes.state === "free") {
    process.stdout.write(
      `Root has Tailscale bring your own devices, and nobody else, to MoonVane at https://${now.host}.\n`,
    );
    asRoot("tailscale", ...carryTo(PHONE_PORT));
  }
  process.stdout.write(`${await pairText(socket, process.stdout.isTTY === true)}\n`);
}

/** Has the sessions' commits say `name` and `email`. */
export function commitsAs(name: string, email: string): void {
  asService("git", "config", "--global", "user.name", name);
  asService("git", "config", "--global", "user.email", email);
  process.stdout.write(`The sessions' commits say ${name} <${email}>.\n`);
}

export const logs = () => asRoot("journalctl", "--unit", "moonvane", "--lines", "200", "--no-pager");

/** Takes MoonVane off this server with `--yes`. Says first what that ends, and what is only here. */
export async function remove(sure: string | undefined, socket: string): Promise<void> {
  if (sure !== undefined && sure !== "--yes") throw new Error(`\`remove\` takes --yes, not ${sure}.`);
  const sessions = (await statusNow(socket))?.sessions ?? [];
  // On disk, since a session that was stopped has its work there too, and the host may not run.
  if (existsSync(PROGRAM)) asService(`${PROGRAM}/bin/moonvane`, "--remote-control", "left");
  const says = [
    ...(sessions.length > 0 ? [`${count(sessions.length, "session")} ${sessions.length === 1 ? "ends" : "end"}.`] : []),
    `The repositories, the worktrees and the sign-ins stay in ${SERVICE_HOME}. \`sudo userdel -r ${SERVICE_USER}\` deletes them too.`,
  ];
  process.stdout.write(`${says.join("\n")}\n`);
  if (!sure) throw new Error(`Nothing is removed yet. \`${THIS} remove --yes\` does it.`);
  selfAsRoot("uninstall");
  process.stdout.write("MoonVane is removed.\n");
}
