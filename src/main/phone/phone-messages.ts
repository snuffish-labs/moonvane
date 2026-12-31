// What you wrote to sessions from a phone (decision 1651), kept until Claude has it: a turn can outlast the session's
// process and MoonVane, and the phone is long put away by then. Sessions go by their link. No Electron import.

import { randomUUID } from "node:crypto";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { HostMsg, WriteMsg } from "@moonvane/core/protocol";

type Message = { id: string; text: string };

const isMessages = (v: unknown): v is Message[] =>
  Array.isArray(v) && v.every((m) => isObject(m) && typeof m.id === "string" && typeof m.text === "string");

export class PhoneMessages {
  private kept = new Map<string, Message[]>();
  // One write at a time: an older one that ended last would send a message again at the next launch.
  private writes: Promise<unknown> = Promise.resolve();

  constructor(
    private file: string,
    private deps: {
      send: (session: string, msg: WriteMsg) => unknown;
      changed: () => void;
      onError: (err: unknown) => void;
    },
  ) {}

  /** Reads what still waits at launch; throws naming the file when it holds anything else. */
  async load(): Promise<void> {
    const data = await readJsonFile(this.file);
    if (data === undefined) return;
    if (!isObject(data) || !Object.values(data).every(isMessages))
      throw new Error(`${this.file} is not a list of messages`);
    this.kept = new Map(Object.entries(data as Record<string, Message[]>));
  }

  /** What Claude doesn't have yet, oldest first. */
  waiting(session: string): string[] {
    return (this.kept.get(session) ?? []).map(({ text }) => text);
  }

  /** Keeps a message and hands it to the session. What waits in sessions other than `all`, the listed ones, is dropped. */
  write(session: string, text: string, all: ReadonlySet<string>): void {
    for (const id of this.kept.keys()) if (!all.has(id)) this.kept.delete(id);
    const message = { id: randomUUID(), text };
    this.kept.set(session, [...(this.kept.get(session) ?? []), message]);
    this.save();
    this.deps.send(session, { type: "write", ...message });
  }

  /** `repeats`: the session ran on through a restart of MoonVane, and says again how it stands. */
  heard(session: string, msg: HostMsg, repeats = false): void {
    const waits = this.kept.get(session);
    if (!waits) return;
    // Its process is new, and whatever the one before still held ended with that.
    if (msg.type === "ready" && !repeats)
      for (const message of waits) this.deps.send(session, { type: "write", ...message });
    if (msg.type !== "wrote") return;
    const left = waits.filter(({ id }) => id !== msg.id);
    if (left.length > 0) this.kept.set(session, left);
    else this.kept.delete(session);
    this.save();
  }

  private save(): void {
    const data = Object.fromEntries(this.kept);
    this.writes = this.writes.then(() => writeJsonAtomic(this.file, data, 0o600)).catch(this.deps.onError);
    this.deps.changed();
  }
}
