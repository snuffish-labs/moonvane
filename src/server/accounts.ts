// Who the server is signed in as. It runs in the host, as the service's user, whose sign-ins the sessions use.

import { type ExecFileException, execFile } from "node:child_process";
import { agyPath } from "@moonvane/core/antigravity-env";
import { isObject } from "@moonvane/core/json-file";
import type { Account, ServerAccounts, SignIn } from "@moonvane/core/server-control";

/** A sign-in is looked up over the network, and one that hangs must not hold up the answer for good. */
const LOOKS_MS = 20_000;

type Ran = { code: number; out: string; err: string } | "missing";

/** Why a tool that was ended from outside says nothing: by its time limit, or by the system. */
function endedBy(err: ExecFileException): Error {
  if (err.killed) return new Error(`It didn't answer within ${LOOKS_MS / 1000} s`);
  return err.signal ? new Error(`It was ended by ${err.signal}`) : err;
}

/** Runs `file` until it ends. Its exit code says whether it is signed in, so that is no error here. */
const run = (file: string, args: string[]): Promise<Ran> =>
  new Promise((done, fail) => {
    execFile(file, args, { timeout: LOOKS_MS }, (err, stdout, stderr) => {
      const said = { out: stdout.trim(), err: stderr.trim() };
      if (!err) done({ code: 0, ...said });
      else if (err.code === "ENOENT") done("missing");
      else if (typeof err.code === "number") done({ code: err.code, ...said });
      else fail(endedBy(err));
    });
  });

const named = (ran: Ran): Account => {
  if (ran === "missing") return { state: "missing" };
  return ran.code === 0 ? { state: "in", as: ran.out || null } : { state: "out" };
};

/** Asks GitHub itself, since a sign-in can be taken back there. So it also fails where GitHub can't be reached. */
async function githubAccount(): Promise<Account> {
  const ran = await run("gh", ["api", "user", "--jq", ".login"]);
  if (ran !== "missing" && ran.code !== 0 && !/gh auth login|HTTP 401/.test(ran.err)) throw new Error(ran.err);
  return named(ran);
}

/** One tool that hangs or breaks says so itself, and leaves the others their answers. */
const looked = (account: Promise<Account>): Promise<Account> =>
  account.catch((err: Error) => ({ state: "failed", why: err.message }));

export function claudeAccount(claude: string): Promise<Account> {
  return looked(
    run(claude, ["auth", "status", "--json"]).then((ran) => {
      if (ran === "missing") return { state: "missing" };
      const said: unknown = JSON.parse(ran.out);
      if (!isObject(said) || said.loggedIn !== true) return { state: "out" };
      return {
        state: "in",
        as: typeof said.subscriptionType === "string" ? `the ${said.subscriptionType} plan` : null,
      };
    }),
  );
}

const AGY_LOGGED_OUT =
  /not logged in|not signed in|not authenticated|signed out|unauthenticated|sign in|login required/i;

function agyVersionLabel(out: string): string | null {
  const firstLine = out.split(/\r?\n/)[0]?.trim() ?? "";
  if (!firstLine) return null;
  return firstLine.startsWith("agy") ? firstLine : `agy ${firstLine}`;
}

export function antigravityAccount(agy: string = agyPath()): Promise<Account> {
  return looked(
    (async (): Promise<Account> => {
      const ver = await run(agy, ["--version"]);
      if (ver === "missing") return { state: "missing" };
      if (ver.code !== 0) throw new Error(ver.err || ver.out || `agy ended with ${ver.code}.`);
      const auth = await run(agy, ["login", "--status"]);
      if (auth === "missing") return { state: "missing" };
      if (auth.code !== 0 || AGY_LOGGED_OUT.test(`${auth.out}\n${auth.err}`)) return { state: "out" };
      return { state: "in", as: agyVersionLabel(ver.out) };
    })(),
  );
}

/** Takes the server's sign-in away. What needs it there can't go on without one. */
export async function signOutHere(account: SignIn, claude: string, agy: string = agyPath()): Promise<void> {
  const [tool, ...words] = {
    claude: [claude, "auth", "logout"],
    antigravity: [agy, "logout"],
    github: ["gh", "auth", "logout", "--hostname", "github.com"],
    azure: ["az", "logout"],
  }[account] as [string, ...string[]];
  const ran = await run(tool, words);
  if (ran === "missing") throw new Error(`${tool} isn't installed on the server.`);
  if (ran.code !== 0) throw new Error(ran.err || ran.out || `${tool} ended with ${ran.code}.`);
}

export async function accountsHere(claude: string, agy: string = agyPath()): Promise<ServerAccounts> {
  const [inClaude, inAntigravity, github, azure, commits] = await Promise.all([
    looked(claudeAccount(claude)),
    looked(antigravityAccount(agy)),
    looked(githubAccount()),
    looked(run("az", ["account", "show", "--query", "user.name", "--output", "tsv"]).then(named)),
    looked(run("git", ["config", "--global", "user.email"]).then(named)),
  ]);
  return { claude: inClaude, antigravity: inAntigravity, github, azure, commits };
}
