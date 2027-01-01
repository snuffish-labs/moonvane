// Holds the phone's way in open while the setting is on (decision 1651): the port, the address Tailscale gives it, and
// what Settings › Phone shows of both. No Electron import.

import type { PhoneAddress, PhoneState } from "../../shared/phone.js";
import { PhoneDoor } from "./phone-door.js";
import type { Phones } from "./phones.js";
import type { Tailscale } from "./tailscale.js";

/** Always the same, so an address left behind by a crash is known as MoonVane's own. */
export const PHONE_PORT = 47831;
/** How often a missing step is looked for again, such as Tailscale starting after MoonVane. */
const AGAIN_MS = 15_000;
/** How often an address that works is looked at, since you can rename the computer or open it to the internet. */
const STILL_MS = 60_000;
/** How long changes to the list gather before phones get them: a turn can change it many times a second. */
const GATHER_MS = 250;

type Deps = {
  phones: Phones;
  tailscale: Pick<Tailscale, "state" | "serve" | "stop">;
  /** The folder of the built pages. */
  webDist: string;
  port: number;
  /** The port, where something else has it open for MoonVane. */
  listens?: Parameters<PhoneDoor["open"]>[0];
  /** Whether a server serves this page. */
  from?: "computer" | "server";
  /** What a phone shows and may do. */
  page: Pick<ConstructorParameters<typeof PhoneDoor>[1], "shown" | "sends" | "onOpen" | "pushKey">;
  onChange: (state: PhoneState) => void;
  onError: (what: string, err: unknown) => void;
};

export class PhoneLink {
  private on = false;
  private tailscale: PhoneState["tailscale"] = "off";
  private address: PhoneAddress = { state: "waiting" };
  private door: PhoneDoor | null = null;
  /** The address Tailscale may carry to the port, until it was taken back: whoever has the port gets what phones send. */
  private host: string | null = null;
  private again: NodeJS.Timeout | null = null;
  private expiry: NodeJS.Timeout | null = null;
  private gathering: NodeJS.Timeout | null = null;
  // One step at a time: turning off while an address is asked for would otherwise leave it open.
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private deps: Deps) {}

  state(): PhoneState {
    const { phones } = this.deps;
    return { tailscale: this.tailscale, address: this.address, code: phones.code(), phones: phones.list() };
  }

  /** Follows the setting: opens the way in, or closes it and ends what is open to a phone. */
  turn(on: boolean): Promise<void> {
    this.on = on;
    if (!on) this.deps.phones.withdraw();
    return this.look();
  }

  /**
   * At launch: opens the way in, or with the setting off takes back an address that a crash left behind. Asks Tailscale
   * for that only when a phone is paired, whose secret something else on the port would get.
   */
  async start(on: boolean): Promise<void> {
    if (!on && this.deps.phones.list().length > 0) {
      const now = await this.deps.tailscale.state();
      if (now.state === "running") this.host = now.host;
    }
    await this.turn(on);
  }

  /** Looks at every step again, and does what it can: opens the port and asks Tailscale for the address. */
  look(): Promise<void> {
    const looked = this.queue.then(() => (this.on ? this.reach() : this.shut()));
    this.queue = looked.catch((err: unknown) => {
      this.address = { state: "failed", why: err instanceof Error ? err.message : String(err) };
      this.deps.onError("opening MoonVane to your phone", err);
    });
    return this.queue.then(() => {
      if (this.again) clearTimeout(this.again);
      this.again = null;
      const wait = this.address.state === "works" ? STILL_MS : AGAIN_MS;
      if (this.on || this.host) this.again = setTimeout(() => void this.look(), wait);
      this.tell();
    });
  }

  /** Shows a code that pairs one phone. Only a press in Settings may ask for it. */
  offer(): void {
    if (this.address.state !== "works") throw new Error("The address has to work before a phone can be paired.");
    const { until } = this.deps.phones.offer();
    if (this.expiry) clearTimeout(this.expiry);
    this.expiry = setTimeout(() => this.tell(), until - Date.now());
    this.tell();
  }

  withdraw(): void {
    this.deps.phones.withdraw();
    this.tell();
  }

  /** Something a phone lists may have changed. */
  listChanged(): void {
    if (!this.door || this.gathering) return;
    this.gathering = setTimeout(() => {
      this.gathering = null;
      this.door?.tell();
    }, GATHER_MS);
  }

  /** Forgets a phone: every request asks for its secret, so the next one is refused, and what it follows ends now. */
  async remove(id: string): Promise<void> {
    const removed = this.deps.phones.remove(id);
    this.door?.tell();
    this.tell();
    await removed;
  }

  /** Closes the way in for good. Doesn't wait in line, since a quit gives it little time. */
  async quit(): Promise<void> {
    this.on = false;
    if (this.host) await this.takeBack(this.host);
    await this.turn(false);
    if (this.again) clearTimeout(this.again);
  }

  tell(): void {
    this.deps.onChange(this.state());
  }

  private async reach(): Promise<void> {
    const { phones, tailscale, port, webDist, page, onError } = this.deps;
    if (this.tailscale === "off") {
      this.tailscale = "looking";
      this.tell();
    }
    const now = await tailscale.state();
    this.tailscale = now.state;
    if (now.state === "running") this.host = now.host;
    // Open for as long as the setting is on, also while Tailscale is away: its address comes back with it.
    if (!this.door) {
      const door = new PhoneDoor(phones, {
        host: () => this.host,
        webDist,
        ...(this.deps.from && { from: this.deps.from }),
        ...page,
        onError: (err) => onError("answering a phone", err),
      });
      try {
        await door.open(this.deps.listens ?? port);
      } catch (err) {
        // An address left from before a crash would now go to whatever has the port.
        if (now.state === "running") await this.takeBack(now.host);
        throw err;
      }
      this.door = door;
    }
    if (now.state !== "running") {
      this.address = { state: "waiting" };
      return;
    }
    if (!this.on) return;
    const served = await tailscale.serve(now.host, port);
    this.address = served.state === "works" ? { state: "works", host: now.host } : served;
  }

  private async shut(): Promise<void> {
    const { door, host } = this;
    this.door = null;
    await door?.close();
    this.tailscale = "off";
    this.address = { state: "waiting" };
    if (host) await this.takeBack(host);
  }

  private async takeBack(host: string): Promise<void> {
    await this.deps.tailscale.stop(host, this.deps.port);
    this.host = null;
  }
}
