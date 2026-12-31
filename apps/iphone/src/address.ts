// Where the app may go: the address MoonVane has on your own Tailscale network, and nowhere else.

/** What Settings › Phone's QR code says: the computer's address, and the code that pairs once. */
export type Scanned = { host: string; code: string | null };

/** Only an HTTPS address that Tailscale gives out, on its usual port. */
function hostOf(url: URL): string | null {
  return url.protocol === "https:" && url.port === "" && url.hostname.endsWith(".ts.net") ? url.hostname : null;
}

/** What its owner calls the computer. */
export const nameOf = (host: string): string => host.replace(/\..*/, "");

const urlOf = (text: string): URL | null => (URL.canParse(text) ? new URL(text) : null);

/** Reads a scanned or typed address, with or without `https://`; null for anything that isn't MoonVane's. */
export function readAddress(text: string): Scanned | null {
  const trimmed = text.trim();
  const url = urlOf(/^\w+:/.test(trimmed) ? trimmed : `https://${trimmed}`);
  const host = url && hostOf(url);
  if (!url || !host) return null;
  return { host, code: /^#([\w-]+)$/.exec(url.hash)?.[1] ?? null };
}

export const pageAt = ({ host, code }: Scanned): string => `https://${host}/${code ? `#${code}` : ""}`;

/** Whether the web view may go to `url`; every other one is Safari's. */
export const staysInside = (url: string, host: string): boolean => {
  const to = urlOf(url);
  return to !== null && hostOf(to) === host;
};
