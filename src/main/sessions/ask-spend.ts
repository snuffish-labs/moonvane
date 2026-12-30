// What MoonVane's own asks of Claude cost, by day and by kind of ask, in ask-spend.json in the profile: they run beside
// the sessions, some without being asked for, so spend.json alone would leave them out. No Electron import, so tests use
// real files.

import type { HostProcess } from "@moonvane/core/host-ask";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type Spent, spentIn } from "@moonvane/core/read-only";
import { dayOf } from "./spend.js";

/** One kind's asks of one day. */
type Asks = { asks: number; usd: number; tokens: Spent["tokens"] };
/** By the local date, then by the ask's kind. */
type Days = Record<string, Record<string, Asks>>;

/** Long enough to compare a week with the one before a change. */
const DAYS = 30;

const isAsks = (v: unknown): v is Asks =>
  isObject(v) && typeof v.asks === "number" && spentIn({ spent: { usd: v.usd, tokens: v.tokens } }) !== null;

async function read(file: string): Promise<Days> {
  const data = await readJsonFile(file);
  if (data === undefined) return {};
  const ok = isObject(data) && Object.values(data).every((day) => isObject(day) && Object.values(day).every(isAsks));
  if (!ok) throw new Error(`${file} is not a map of day to what Claude was asked`);
  return data as Days;
}

/** The file's one writer: adds an ask at a time, since several can end together. */
export function askSpendFile(file: string) {
  let last: Promise<unknown> = Promise.resolve();
  return {
    add(kind: string, { usd, tokens }: Spent, now: number): Promise<void> {
      const job = async () => {
        const days = await read(file);
        const today = dayOf(now);
        const was = days[today]?.[kind] ?? {
          asks: 0,
          usd: 0,
          tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        };
        const sum: Asks = {
          asks: was.asks + 1,
          usd: was.usd + usd,
          tokens: {
            input: was.tokens.input + tokens.input,
            output: was.tokens.output + tokens.output,
            cacheRead: was.tokens.cacheRead + tokens.cacheRead,
            cacheWrite: was.tokens.cacheWrite + tokens.cacheWrite,
          },
        };
        const first = dayOf(now - (DAYS - 1) * 86_400_000);
        const kept = Object.entries({ ...days, [today]: { ...days[today], [kind]: sum } }).filter(
          ([day]) => day >= first,
        );
        await writeJsonAtomic(file, Object.fromEntries(kept));
      };
      const done = last.then(job);
      last = done.catch(() => undefined);
      return done;
    },
  };
}

/** `host` as it is, with `add` told the kind of the ask it is sent and what that cost, once it answers or fails. */
export function countingAsks(host: HostProcess, add: (kind: string, spent: Spent) => void): HostProcess {
  let kind: string | null = null;
  host.once("message", (reply) => {
    const spent = spentIn(reply);
    if (kind !== null && spent) add(kind, spent);
  });
  return {
    get pid() {
      return host.pid;
    },
    stdout: host.stdout,
    stderr: host.stderr,
    postMessage(msg) {
      if (isObject(msg) && typeof msg.kind === "string") kind = msg.kind;
      host.postMessage(msg);
    },
    once: (event, fn) => host.once(event as never, fn as never),
    kill: () => host.kill(),
  };
}
