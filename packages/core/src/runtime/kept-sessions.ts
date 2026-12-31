// The sessions a host on a server runs, in a file: with a restart of the server it goes on with them.

import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { type HostMsg, type PoolMainMsg, poolMainMsgOf } from "../protocol.js";

export type Spawn = Extract<PoolMainMsg, { type: "spawn" }>;

/** What picks where a session starts from. One that is started again resumes instead, on the model it has by then. */
const STARTS = ["--resume", "--fork", "--title", "--model"];

/** `args` without `flags`, each of which has a value: in the same word or the next. */
function without(args: readonly string[], flags: readonly string[]): string[] {
  const left: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (flags.includes(arg)) i += 1;
    else if (!flags.some((flag) => arg.startsWith(`${flag}=`))) left.push(arg);
  }
  return left;
}

const replaced = (args: readonly string[], flag: string, value: string | null): string[] => [
  ...without(args, [flag]),
  ...(value === null ? [] : [flag, value]),
];

/** The trust you gave in a session holds for its next start, until its settings change and it asks again. */
function trustAfter(args: string[], cwd: string, msg: HostMsg): string[] {
  if (msg.type === "card" && msg.card.kind === "trust") return without(args, ["--trusted-before"]);
  const own = msg.type === "trust" ? (msg.remember === false ? msg : msg.own) : undefined;
  return own?.cwd === cwd ? replaced(args, "--trusted-before", own.fingerprint) : args;
}

/** How the session that `args` started in `cwd` is started again, once it has said `msg`. */
export function argsAfter(args: string[], cwd: string, msg: HostMsg): string[] {
  if (msg.type === "session")
    return msg.id === null ? without(args, ["--resume", "--fork"]) : [...without(args, STARTS), "--resume", msg.id];
  if (msg.type === "mode") return replaced(args, "--permission-mode", msg.mode);
  if (msg.type === "effort") return replaced(args, "--effort", msg.effort);
  return trustAfter(args, cwd, msg);
}

export class KeptSessions {
  private readonly sessions: Map<string, Spawn>;

  /** Throws on a file that can't be read: to start with none would lose the sessions in it. */
  constructor(private readonly file: string) {
    this.sessions = new Map(readKept(file).map((spawn) => [spawn.id, spawn]));
  }

  all(): Spawn[] {
    return [...this.sessions.values()];
  }

  started({ signIn: _, ...spawn }: Spawn): void {
    this.sessions.set(spawn.id, spawn);
    this.save();
  }

  heard(id: string, msg: HostMsg): void {
    const spawn = this.sessions.get(id);
    if (!spawn) return;
    const args = argsAfter(spawn.args, spawn.cwd, msg);
    if (args.join("\0") === spawn.args.join("\0")) return;
    this.sessions.set(id, { ...spawn, args });
    this.save();
  }

  ended(id: string): void {
    if (this.sessions.delete(id)) this.save();
  }

  /** At once, so that the power can go right after. Its folder names and words are for this user alone. */
  private save(): void {
    const tmp = `${this.file}.tmp`;
    try {
      writeFileSync(tmp, `${JSON.stringify(this.all(), null, 2)}\n`, { mode: 0o600 });
      renameSync(tmp, this.file);
    } catch (err) {
      // The sessions themselves run on, so this ends none of them.
      const why = err instanceof Error ? err.message : String(err);
      process.stderr.write(`moonvane: a restart won't bring the sessions back as they are now: ${why}\n`);
    }
  }
}

function readKept(file: string): Spawn[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const kept: unknown = JSON.parse(text);
  if (!Array.isArray(kept)) throw new Error(`${file} is not a list of sessions`);
  return kept.map((one) => {
    const spawn = poolMainMsgOf(one);
    if (spawn?.type !== "spawn") throw new Error(`${file} has a session that can't be read`);
    return spawn;
  });
}
