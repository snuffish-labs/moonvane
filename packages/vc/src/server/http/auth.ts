import { randomBytes, timingSafeEqual } from "node:crypto";

export function newSecret(): string {
  return randomBytes(24).toString("base64url");
}

/** Constant-time string compare (ported from server.cjs:270-275). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export function pathnameOf(url: string): string {
  const q = url.indexOf("?");
  return q >= 0 ? url.slice(0, q) : url;
}

const BASE_HEADERS = {
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

/**
 * Screen route, served from its own port so the frame is cross-origin to the app without a
 * `sandbox` attribute (the Claude desktop app's browser never loads sandboxed iframes, 2026-12-03).
 * Framed only by the app's origins (`appOrigins`), scripts only by nonce, no network.
 * The app frames it from another port, so CORP is same-site rather than same-origin.
 */
export function screenHeaders(nonce: string, appOrigins: string[]): Record<string, string> {
  return {
    ...BASE_HEADERS,
    "Content-Type": "text/html; charset=utf-8",
    "Cross-Origin-Resource-Policy": "same-site",
    "Content-Security-Policy":
      `default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; ` +
      `connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors ${appOrigins.join(" ")}`,
  };
}

export function plainHeaders(contentType = "text/plain; charset=utf-8"): Record<string, string> {
  return { ...BASE_HEADERS, "Content-Type": contentType, "X-Frame-Options": "DENY" };
}
