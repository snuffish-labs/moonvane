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

/** A computer's name out of its address on Tailscale. */
export const computerOf = (host: string): string => host.split(".")[0] ?? host;
