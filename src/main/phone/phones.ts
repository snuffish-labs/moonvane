// The phones that may reach MoonVane, and the code that pairs a new one (decision 1651). No Electron import.

import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { PairingCode, Phone } from "../../shared/phone.js";
import { type PushTo, pushToOf } from "./web-push.js";

/** `push`: where its notifications go, while it takes them. */
type Kept = Phone & { hash: string; push?: PushTo };

const CODE_MS = 2 * 60_000;
/** Without the letters and digits that look alike. */
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;
/** Wrong tries before a code is worth nothing. */
const TRIES = 5;
const MAX_NAME = 60;
/** How old `seenAt` may get, so a phone that asks often doesn't write the file each time. */
const SEEN_MS = 60_000;

const hashOf = (text: string) => createHash("sha256").update(text).digest();
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/** A code as it is compared: people type it with spaces, dashes and small letters. */
const plain = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

const isKept = (v: unknown): v is Kept =>
  isObject(v) &&
  typeof v.id === "string" &&
  typeof v.name === "string" &&
  typeof v.pairedAt === "number" &&
  typeof v.seenAt === "number" &&
  typeof v.hash === "string" &&
  (v.push === undefined || (isObject(v.push) && pushToOf({ ...v.push, keys: v.push }) !== null));

const shown = ({ id, name, pairedAt, seenAt }: Kept): Phone => ({ id, name, pairedAt, seenAt });

export class Phones {
  private kept: Kept[] = [];
  private open: (PairingCode & { tries: number }) | null = null;
  // One write at a time: an older one that ended last would bring a removed phone back at the next launch.
  private writes: Promise<unknown> = Promise.resolve();

  /** `onChange` hears of a phone that paired or was seen, and of a code that ended. */
  constructor(
    private file: string,
    private onChange: () => void,
  ) {}

  /** Reads the paired phones at launch; throws naming the file when it isn't a list of them. */
  async load(): Promise<void> {
    const data = await readJsonFile(this.file);
    if (data === undefined) return;
    if (!Array.isArray(data) || !data.every(isKept)) throw new Error(`${this.file} is not a list of paired phones`);
    this.kept = data;
  }

  list(): Phone[] {
    return this.kept.map(shown);
  }

  /** A new code, which takes the place of the one before. Only a press in MoonVane's window may ask for it. */
  offer(): PairingCode {
    const letters = Array.from({ length: CODE_LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    const code = `${letters.slice(0, 4)}-${letters.slice(4)}`;
    this.open = { code, until: Date.now() + CODE_MS, tries: 0 };
    return { code, until: this.open.until };
  }

  /** The code a phone can pair with now. */
  code(): PairingCode | null {
    const { open } = this;
    return open && Date.now() < open.until ? { code: open.code, until: open.until } : null;
  }

  withdraw(): void {
    this.open = null;
  }

  /** Trades the open code for the new phone's secret, once; null for any other code, or one that ran out. */
  async pair(code: string, name: string): Promise<{ phone: Phone; secret: string } | null> {
    const open = this.open;
    if (!open || Date.now() >= open.until) return null;
    if (!same(hashOf(plain(code)), hashOf(plain(open.code)))) {
      open.tries += 1;
      if (open.tries >= TRIES) {
        this.open = null;
        this.onChange();
      }
      return null;
    }
    // Before the write, so a second request with the same code finds none.
    this.open = null;
    const secret = randomBytes(32).toString("base64url");
    const now = Date.now();
    const phone: Kept = {
      id: randomUUID(),
      name: name.trim().slice(0, MAX_NAME) || "Phone",
      pairedAt: now,
      seenAt: now,
      hash: hashOf(secret).toString("base64url"),
    };
    this.kept = [...this.kept, phone];
    try {
      await this.save();
    } catch (err) {
      this.kept = this.kept.filter((p) => p.id !== phone.id);
      throw err;
    } finally {
      this.onChange();
    }
    return { phone: shown(phone), secret };
  }

  /** The phone that holds `secret`, or null. */
  holding(secret: string): Phone | null {
    const hash = hashOf(secret);
    const found = this.kept.find((p) => same(Buffer.from(p.hash, "base64url"), hash));
    return found ? shown(found) : null;
  }

  /** Notes that a phone asked for something. */
  async seen(id: string): Promise<void> {
    const now = Date.now();
    const phone = this.kept.find((p) => p.id === id);
    if (!phone || now - phone.seenAt < SEEN_MS) return;
    this.kept = this.kept.map((p) => (p.id === id ? { ...p, seenAt: now } : p));
    this.onChange();
    await this.save();
  }

  /** Where the phones that take notifications get them. */
  pushes(): PushTo[] {
    return this.kept.flatMap(({ push }) => (push ? [push] : []));
  }

  /** Has a phone get notifications at `push`. */
  async takePushes(id: string, push: PushTo): Promise<void> {
    const phone = this.kept.find((p) => p.id === id);
    if (!phone || JSON.stringify(phone.push) === JSON.stringify(push)) return;
    this.kept = this.kept.map((p) => (p.id === id ? { ...p, push } : p));
    await this.save();
  }

  /** The address `endpoint` takes no more. The phone may have given another since, which stays. */
  async dropPush(endpoint: string): Promise<void> {
    if (!this.kept.some((p) => p.push?.endpoint === endpoint)) return;
    this.kept = this.kept.map(({ push, ...p }) => (push && push.endpoint !== endpoint ? { ...p, push } : p));
    await this.save();
  }

  /** Forgets a phone at once, also when the file can't be written, which it then rejects with. */
  async remove(id: string): Promise<void> {
    this.kept = this.kept.filter((p) => p.id !== id);
    await this.save();
  }

  private save(): Promise<void> {
    const written = this.writes.then(() => writeJsonAtomic(this.file, this.kept, 0o600));
    // The caller gets the failure; the next write only needs to go on.
    this.writes = written.catch(() => undefined);
    return written;
  }
}
