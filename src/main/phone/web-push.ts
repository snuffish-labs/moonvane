// A notification for a phone's browser, as the push service wants it: encrypted for that one browser (RFC 8291) and
// signed with MoonVane's own key (RFC 8292). Node's crypto has every part. No Electron import.

import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";
import { isObject } from "@moonvane/core/json-file";

/** What a browser gave MoonVane to reach it by. */
export type PushTo = { endpoint: string; p256dh: string; auth: string };

/** Who sends, as a push service asks for in case of trouble; nothing of the user's. */
const SENDER = "https://github.com/snuffish-labs/moonvane";
const RECORD_SIZE = 4096;
/** How long a push service keeps a notification for a phone that is off. */
const KEEP_S = 12 * 3600;
/** How long a signature holds: a push service takes at most a day. */
const SIGNED_S = 12 * 3600;
const GIVE_UP_MS = 30_000;

const bytes = (text: string) => Buffer.from(text, "base64url");

/** Checked where a phone sends it: only Apple's push service, so a phone can't have MoonVane call another address. */
export function pushToOf(data: unknown): PushTo | null {
  if (!isObject(data) || !isObject(data.keys)) return null;
  const { endpoint, keys } = data;
  const { p256dh, auth } = keys;
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string") return null;
  const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
  if (url?.protocol !== "https:" || url.port !== "" || !url.hostname.endsWith(".push.apple.com")) return null;
  const key = bytes(p256dh);
  return key.length === 65 && key[0] === 4 && bytes(auth).length === 16 ? { endpoint: url.href, p256dh, auth } : null;
}

/** `text` for `to` alone. Each message has a key pair and a salt of its own; `fixed` are the RFC's example's. */
export function encrypted(
  text: string,
  { p256dh, auth }: Omit<PushTo, "endpoint">,
  fixed?: { key: Buffer; salt: Buffer },
): Buffer {
  const own = createECDH("prime256v1");
  if (fixed) own.setPrivateKey(fixed.key);
  else own.generateKeys();
  const theirs = bytes(p256dh);
  const mine = own.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), theirs, mine]);
  const secret = Buffer.from(hkdfSync("sha256", own.computeSecret(theirs), bytes(auth), info, 32));
  const part = (name: string, length: number) =>
    Buffer.from(hkdfSync("sha256", secret, salt, `Content-Encoding: ${name}\0`, length));
  const cipher = createCipheriv("aes-128-gcm", part("aes128gcm", 16), part("nonce", 12));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD_SIZE);
  // The 2 ends the last record, which is the only one.
  const body = [cipher.update(text), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()];
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, ...body]);
}

/** MoonVane's key pair for push services, both halves in base64url. */
export type SigningKey = { publicKey: string; privateKey: string };

export function newSigningKey(): SigningKey {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  // A leading zero byte is left out of the number, but not of a key.
  const secret = pair.getPrivateKey("hex").padStart(64, "0");
  return { publicKey: pair.getPublicKey("base64url"), privateKey: Buffer.from(secret, "hex").toString("base64url") };
}

/** The `Authorization` of a push to `endpoint`. */
export function signature(endpoint: string, { publicKey, privateKey }: SigningKey, now: number): string {
  const point = bytes(publicKey);
  const jwk = {
    ...{ kty: "EC", crv: "P-256", d: privateKey },
    x: point.subarray(1, 33).toString("base64url"),
    y: point.subarray(33).toString("base64url"),
  };
  const json = (part: object) => Buffer.from(JSON.stringify(part)).toString("base64url");
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + SIGNED_S, sub: SENDER };
  const said = `${json({ typ: "JWT", alg: "ES256" })}.${json(claims)}`;
  const key = createPrivateKey({ key: jwk, format: "jwk" });
  const signed = sign("sha256", Buffer.from(said), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${said}.${signed.toString("base64url")}, k=${publicKey}`;
}

/** The push service won't take it, however often it is asked. */
export class PushRefused extends Error {}

/** Sends `text` to a browser. False when that no longer takes any: it was turned off there, or the app deleted. */
export async function push(text: string, to: PushTo, key: SigningKey): Promise<boolean> {
  const reply = await fetch(to.endpoint, {
    method: "POST",
    headers: {
      Authorization: signature(to.endpoint, key, Date.now()),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(KEEP_S),
      Urgency: "high",
    },
    body: new Uint8Array(encrypted(text, to)),
    redirect: "error",
    signal: AbortSignal.timeout(GIVE_UP_MS),
  });
  if (reply.status === 404 || reply.status === 410) return false;
  if (!reply.ok) {
    const why = `The push service answered ${reply.status}: ${(await reply.text()).slice(0, 200)}`;
    throw reply.status === 429 || reply.status >= 500 ? new Error(why) : new PushRefused(why);
  }
  return true;
}
