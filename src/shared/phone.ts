// What Settings › Phone shows (decision 1651), as main sends it to the Settings window.

/** A paired phone, as Settings lists it; `seenAt` is within a minute. */
export type Phone = { id: string; name: string; pairedAt: number; seenAt: number };

/** What pairs one phone, until `until` (ms since the epoch). */
export type PairingCode = { code: string; until: number };

/**
 * The HTTPS address Tailscale gives MoonVane. `consent`: HTTPS is off for your devices, and `url` is Tailscale's page
 * that turns it on.
 */
export type PhoneAddress =
  | { state: "waiting" }
  | { state: "works"; host: string }
  | { state: "consent"; url: string }
  | { state: "failed"; why: string };

export type PhoneState = {
  /** `looking` until Tailscale has answered once. */
  tailscale: "off" | "looking" | "missing" | "stopped" | "running";
  address: PhoneAddress;
  code: PairingCode | null;
  phones: Phone[];
};

/** One row of the phone's list; `at` is since when it waits or works, else when something last happened in it. */
export type PhoneRow = {
  id: string;
  name: string;
  line: string;
  ring: "idle" | "waiting" | "working" | "done";
  at: number | null;
};

/** What a paired phone shows first: what needs you, in Needs you's order, then the other sessions, the latest first. */
export type PhoneList = { computer: string; waiting: PhoneRow[]; sessions: PhoneRow[] };

/** Where the page follows its list: one JSON `PhoneList` an event, whenever it changes and at least every `BEAT_MS`. */
export const PHONE_LIST = "/api/list";
export const BEAT_MS = 15_000;

/** A computer's name out of its address on Tailscale. */
export const computerOf = (host: string): string => host.split(".")[0] ?? host;
