// Tells the paired phones that something needs you (decision 1651): the session's name, and never what it asks. No
// Electron import.

import { setTimeout } from "node:timers/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { PhoneAt } from "../../shared/phone.js";
import type { Phones } from "./phones.js";
import { newSigningKey, PushRefused, type PushTo, push, type SigningKey } from "./web-push.js";

/** How long it waits before each new try, such as while the computer changes network. */
const AGAIN_MS = [5_000, 30_000, 120_000];

const isKey = (v: unknown): v is SigningKey =>
  isObject(v) && typeof v.publicKey === "string" && typeof v.privateKey === "string";

export class PhonePushes {
  private signing: Promise<SigningKey> | null = null;

  constructor(
    private file: string,
    private phones: Pick<Phones, "pushes" | "dropPush">,
    private onError: (err: unknown) => void,
  ) {}

  /** The key a phone's browser ties its address to: made the first time a phone asks, and kept, as another ends them all. */
  async key(): Promise<string> {
    return (await this.keys()).publicKey;
  }

  /** Tells each phone that takes notifications. `name` is the session's; null for what comes from none. `entry`: what waits. */
  async tell(name: string | null, at: PhoneAt & { entry: string }): Promise<void> {
    const to = this.phones.pushes();
    if (to.length === 0) return;
    const text = JSON.stringify({ title: name === null ? "Something needs you" : `${name} needs you`, ...at });
    await Promise.all(to.map((phone) => this.send(text, phone).catch(this.onError)));
  }

  private async send(text: string, phone: PushTo): Promise<void> {
    const key = await this.keys();
    for (const wait of [...AGAIN_MS, null]) {
      try {
        if (!(await push(text, phone, key))) await this.phones.dropPush(phone.endpoint);
        return;
      } catch (err) {
        if (wait === null || err instanceof PushRefused) throw err;
        await setTimeout(wait);
      }
      // Removed meanwhile, it gets nothing more.
      if (!this.phones.pushes().some(({ endpoint }) => endpoint === phone.endpoint)) return;
    }
  }

  private keys(): Promise<SigningKey> {
    this.signing ??= this.read().catch((err: unknown) => {
      // The next one tries again.
      this.signing = null;
      throw err;
    });
    return this.signing;
  }

  private async read(): Promise<SigningKey> {
    const kept = await readJsonFile(this.file);
    if (isKey(kept)) return kept;
    if (kept !== undefined) throw new Error(`${this.file} is not a key for notifications`);
    const made = newSigningKey();
    await writeJsonAtomic(this.file, made, 0o600);
    return made;
  }
}
